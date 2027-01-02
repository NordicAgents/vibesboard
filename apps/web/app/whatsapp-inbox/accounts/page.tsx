'use client'

import { useEffect, useState, useCallback } from 'react'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { PageHeader } from '@/components/ui/page-header'
import { EmptyState } from '@/components/ui/empty-state'
import { DataTable } from '@/components/ui/data-table'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { FacebookSDKProvider } from '@/components/whatsapp-inbox/facebook-sdk-provider'
import {
  ChannelConnect,
  FinishSetup,
  configFor
} from '@/components/channel-connect'
import { ConnectApiKeyDialog } from '@/components/whatsapp-inbox/connect-api-key-dialog'
import { ConnectByoaDialog } from '@/components/whatsapp-inbox/connect-byoa-dialog'
import { useTenantFeatures } from '@/hooks/use-tenant-features'
import { ConnectOptions } from '@/components/connect-options'
import { MessageSquare, Trash2, Key, Building2 } from 'lucide-react'
import toast from 'react-hot-toast'

interface InboxAccount {
  id: string
  tenantId: string
  wabaId: string
  phoneNumberId: string
  displayPhoneNumber: string
  businessName: string
  status: string
  connectedAt: string
  assignedAgentId?: string | null
  agentAutoReply?: boolean
  webhookSubscribed: boolean
  connectionMethod?: 'oauth' | 'api_key' | 'byoa'
}

export default function WhatsAppInboxAccountsPage() {
  const [tenantId, setTenantId] = useState<string | null>(null)
  const [setup, setSetup] = useState<string | null>(null)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.has('setup')) {
      setSetup(params.get('setup'))
      window.history.replaceState(null, '', window.location.pathname)
    }
  }, [])
  const [accounts, setAccounts] = useState<InboxAccount[]>([])
  const [loading, setLoading] = useState(true)
  const [disconnectId, setDisconnectId] = useState<string | null>(null)
  const [disconnecting, setDisconnecting] = useState(false)
  const [apiKeyDialogOpen, setApiKeyDialogOpen] = useState(false)
  const [byoaDialogOpen, setByoaDialogOpen] = useState(false)
  const { isEnabled, loading: featuresLoading } = useTenantFeatures(tenantId)

  const fetchAccounts = useCallback(async () => {
    if (!tenantId) return
    try {
      const res = await fetch(
        `/api/tenants/${tenantId}/whatsapp-inbox/accounts`
      )
      if (res.ok) {
        setAccounts(await res.json())
      }
    } catch (err) {
      console.error('Failed to fetch accounts:', err)
    } finally {
      setLoading(false)
    }
  }, [tenantId])

  useEffect(() => {
    fetch('/api/tenants/current')
      .then(r => r.json())
      .then(data => setTenantId(data.tenantId))
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (tenantId) fetchAccounts()
  }, [tenantId, fetchAccounts])

  const handleDisconnect = async () => {
    if (!disconnectId || !tenantId) return
    setDisconnecting(true)
    try {
      const res = await fetch(
        `/api/tenants/${tenantId}/whatsapp-inbox/accounts/${disconnectId}`,
        { method: 'DELETE' }
      )
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || 'Failed to disconnect')
      }
      toast.success('Account disconnected')
      fetchAccounts()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setDisconnecting(false)
      setDisconnectId(null)
    }
  }

  const columns = [
    {
      key: 'businessName',
      label: 'Business',
      sortable: true,
      render: (account: InboxAccount) => (
        <div>
          <p className="font-medium text-foreground">{account.businessName}</p>
          <p className="text-xs text-muted-foreground">
            {account.displayPhoneNumber}
          </p>
        </div>
      )
    },
    {
      key: 'connectionMethod',
      label: 'Method',
      render: (account: InboxAccount) => {
        const method = account.connectionMethod || 'oauth'
        const labels: Record<string, string> = {
          oauth: 'One-click',
          api_key: 'Access token',
          byoa: 'Own Meta app'
        }
        return <Badge variant="secondary">{labels[method] || method}</Badge>
      }
    },
    {
      key: 'status',
      label: 'Status',
      render: (account: InboxAccount) => (
        <Badge
          variant={
            account.status === 'active' && account.webhookSubscribed
              ? 'default'
              : 'secondary'
          }
        >
          {account.status === 'active' && !account.webhookSubscribed
            ? 'Check webhook setup'
            : account.status}
        </Badge>
      )
    },
    {
      key: 'connectedAt',
      label: 'Connected',
      sortable: true,
      render: (account: InboxAccount) => (
        <span className="text-sm text-muted-foreground">
          {new Date(account.connectedAt).toLocaleDateString()}
        </span>
      )
    },
    {
      key: 'actions',
      label: '',
      render: (account: InboxAccount) => (
        <>
          {account.status === 'active' && (
            <Button
              variant="link"
              size="sm"
              onClick={() => setSetup(account.id)}
            >
              Set up & test
            </Button>
          )}
          <Button
            aria-label="Manage connection"
            variant="ghost"
            size="icon"
            onClick={e => {
              e.stopPropagation()
              setDisconnectId(account.id)
            }}
            className="text-muted-foreground hover:text-red-600"
          >
            <Trash2 className="size-4" />
          </Button>
        </>
      )
    }
  ]

  const selected = accounts.find(a => a.id === setup && a.status === 'active')
  const oneClick =
    isEnabled('WHATSAPP_INBOX_OAUTH') &&
    !!process.env.NEXT_PUBLIC_META_APP_ID &&
    !!configFor('whatsapp')
  const advanced =
    isEnabled('WHATSAPP_INBOX_API_KEY') || isEnabled('WHATSAPP_INBOX_BYOA')
  const connectOptions = tenantId ? (
    <ConnectOptions
      primary={
        oneClick ? (
          <ChannelConnect
            channel="whatsapp"
            tenantId={tenantId}
            onConnected={id => {
              setSetup(id)
              void fetchAccounts()
            }}
          />
        ) : (
          <span className="text-sm text-muted-foreground">
            Ask your admin to enable WhatsApp login.
          </span>
        )
      }
      others={
        advanced && (
          <>
            {isEnabled('WHATSAPP_INBOX_API_KEY') && (
              <Button
                variant="outline"
                onClick={() => setApiKeyDialogOpen(true)}
              >
                <Key className="mr-2 size-4" />
                API key / access token
              </Button>
            )}
            {isEnabled('WHATSAPP_INBOX_BYOA') && (
              <Button variant="outline" onClick={() => setByoaDialogOpen(true)}>
                <Building2 className="mr-2 size-4" />
                Bring your own app (BYOA)
              </Button>
            )}
          </>
        )
      }
    />
  ) : null

  return (
    <FacebookSDKProvider>
      <div className="container max-w-5xl py-6">
        <Link
          className="mb-5 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
          href="/channels"
        >
          <ArrowLeft className="size-4" />
          Channels
        </Link>
        <PageHeader
          title="WhatsApp Accounts"
          description="Connect your WhatsApp Business Account via Meta to manage conversations."
          actions={
            accounts.length > 0 && tenantId && !featuresLoading
              ? connectOptions
              : undefined
          }
        />

        {!loading && accounts.length === 0 ? (
          <EmptyState
            icon={MessageSquare}
            title="Connect WhatsApp"
            description="Sign in with Facebook and choose a business number. Have your phone ready for verification."
            action={tenantId && !featuresLoading ? connectOptions : undefined}
          />
        ) : (
          <DataTable
            data={accounts}
            columns={columns}
            loading={loading}
            searchKeys={['businessName', 'displayPhoneNumber']}
            searchPlaceholder="Search accounts..."
          />
        )}

        <AlertDialog
          open={!!disconnectId}
          onOpenChange={() => setDisconnectId(null)}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Disconnect account?</AlertDialogTitle>
              <AlertDialogDescription>
                This will stop receiving messages for this WhatsApp number.
                Existing conversations will be preserved.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDisconnect}
                disabled={disconnecting}
                className="bg-red-600 hover:bg-red-700"
              >
                {disconnecting ? 'Disconnecting...' : 'Disconnect'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      {selected && tenantId && (
        <FinishSetup
          key={selected.id}
          channel="whatsapp"
          tenantId={tenantId}
          id={selected.id}
          label={selected.displayPhoneNumber}
          assigned={
            selected.agentAutoReply === false ? null : selected.assignedAgentId
          }
          onClose={() => {
            setSetup(null)
            void fetchAccounts()
          }}
        />
      )}
      <ConnectApiKeyDialog
        open={apiKeyDialogOpen}
        onOpenChange={setApiKeyDialogOpen}
        onSuccess={fetchAccounts}
      />

      <ConnectByoaDialog
        open={byoaDialogOpen}
        onOpenChange={setByoaDialogOpen}
        onSuccess={fetchAccounts}
      />
    </FacebookSDKProvider>
  )
}
