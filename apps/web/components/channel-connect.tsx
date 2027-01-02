'use client'
import { useState, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog'
import { useFacebookSDK } from './whatsapp-inbox/facebook-sdk-provider'
import toast from 'react-hot-toast'
import Link from 'next/link'

type Channel = 'whatsapp' | 'instagram'
type Choice = { label: string; ticket: string; needsPin?: boolean }
export function configFor(channel: Channel) {
  return (
    (channel === 'whatsapp'
      ? process.env.NEXT_PUBLIC_WHATSAPP_LOGIN_CONFIG_ID
      : process.env.NEXT_PUBLIC_INSTAGRAM_LOGIN_CONFIG_ID) ||
    process.env.NEXT_PUBLIC_FB_LOGIN_CONFIG_ID
  )
}
export function ChannelConnect({
  channel,
  tenantId,
  onConnected
}: {
  channel: Channel
  tenantId: string
  onConnected: (id: string) => void
}) {
  const wa = channel === 'whatsapp'
  const name = wa ? 'WhatsApp' : 'Instagram'
  const direct = !wa && !!process.env.NEXT_PUBLIC_INSTAGRAM_APP_ID
  const { isLoaded, error } = useFacebookSDK()
  const [busy, setBusy] = useState(false)
  const [choices, setChoices] = useState<Choice[]>([])
  const [selected, setSelected] = useState(0)
  const [pin, setPin] = useState('')
  const [coexist, setCoexist] = useState(false)
  const choice = choices[selected]
  async function submit(
    body: { code: string } | { ticket: string; pin: string }
  ) {
    try {
      setBusy(true)
      const res = await fetch('/api/' + channel + '-inbox/auth/callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, tenantId })
      })
      const data = await res.json()
      if (!res.ok)
        throw new Error(data.error || 'Could not connect. Try again.')
      if (data.choices) {
        setChoices(data.choices)
        setSelected(data.choices.length === 1 ? 0 : -1)
        return
      }
      setChoices([])
      setPin('')
      onConnected(data.id)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Try connecting again.')
    } finally {
      setBusy(false)
    }
  }
  function login() {
    setBusy(true)
    window.FB.login(
      response => {
        const code = response.authResponse?.code
        if (code) void submit({ code })
        else {
          setBusy(false)
          if (response.status === 'not_authorized')
            toast.error('Allow access to your business account to continue.')
        }
      },
      {
        config_id: configFor(channel),
        response_type: 'code',
        override_default_response_type: true,
        ...(wa
          ? {
              extras: {
                setup: {},
                featureType: coexist ? 'whatsapp_business_app_onboarding' : '',
                sessionInfoVersion: 3
              }
            }
          : {})
      }
    )
  }
  if (direct)
    return (
      <Button asChild>
        <a
          href={
            '/api/instagram-inbox/auth/direct?start=1&tenant=' +
            encodeURIComponent(tenantId)
          }
        >
          Connect Instagram
        </a>
      </Button>
    )
  return (
    <div className="flex flex-col items-center gap-2">
      {wa && process.env.NEXT_PUBLIC_WHATSAPP_COEXISTENCE === 'true' && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={coexist}
            disabled={busy}
            onChange={e => setCoexist(e.target.checked)}
          />
          Keep using the WhatsApp Business app
        </label>
      )}
      <Button disabled={busy || !isLoaded} onClick={login}>
        {error ? 'Login unavailable' : busy ? 'Connecting…' : 'Connect ' + name}
      </Button>
      <Dialog
        open={choices.length > 0}
        onOpenChange={open => {
          if (!open && !busy) {
            setChoices([])
            setPin('')
          }
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Confirm your {name} account</DialogTitle>
            <DialogDescription>
              Choose where to receive and reply to customer messages.
            </DialogDescription>
          </DialogHeader>
          {choices.map((item, i) => (
            <label
              key={i}
              className="flex cursor-pointer items-center gap-3 rounded-lg border p-3"
            >
              <input
                type="radio"
                name="asset"
                disabled={busy}
                checked={selected === i}
                onChange={() => {
                  setSelected(i)
                  setPin('')
                }}
              />
              {item.label}
            </label>
          ))}
          {choice?.needsPin && (
            <label className="space-y-2 text-sm">
              Choose a six-digit WhatsApp two-step verification PIN. Keep it
              safe for future registration.
              <Input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
              />
            </label>
          )}
          <Button
            disabled={!choice || busy || (choice?.needsPin && pin.length !== 6)}
            onClick={() => submit({ ticket: choice.ticket, pin })}
          >
            {busy ? 'Connecting…' : 'Confirm and continue'}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export function FinishSetup({
  channel,
  tenantId,
  id,
  label,
  assigned,
  onClose
}: {
  channel: Channel
  tenantId: string
  id: string
  label: string
  assigned?: string | null
  onClose: () => void
}) {
  const [agents, setAgents] = useState<{ id: string; name: string }[]>([])
  const [agent, setAgent] = useState(assigned || '')
  const [testing, setTesting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [received, setReceived] = useState(false)
  const [failed, setFailed] = useState(false)
  const url =
    '/api/tenants/' + tenantId + '/' + channel + '-inbox/accounts/' + id
  useEffect(() => {
    fetch('/api/agents?tenant_id=' + tenantId + '&limit=50')
      .then(async r => {
        if (!r.ok) throw Error()
        setAgents((await r.json()).agents || [])
      })
      .catch(() =>
        toast.error(
          'Could not load agents. You can assign one later in the inbox.'
        )
      )
  }, [tenantId])
  useEffect(() => {
    if (!testing) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const start = Date.now()
    async function check() {
      try {
        const r = await fetch(url + '/conversations', { cache: 'no-store' })
        if (!r.ok) throw Error()
        const rows = await r.json()
        if (!active) return
        if (
          rows.some(
            (row: { windowExpiresAt?: string }) =>
              Date.parse(row.windowExpiresAt || '') >= start + 86400000
          )
        ) {
          setReceived(true)
          return
        }
        if (Date.now() - start < 120000) {
          timer = setTimeout(check, 4000)
          return
        }
      } catch {
        /* Show a recovery action below. */
      }
      if (active) setFailed(true)
    }
    void check()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [testing, url])
  async function save() {
    setBusy(true)
    try {
      const r = await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assignedAgentId: agent || null,
          agentAutoReply: !!agent
        })
      })
      if (!r.ok) throw Error()
      setTesting(true)
    } catch {
      toast.error('Could not save your reply settings. Please retry.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {testing ? 'Test your connection' : 'Who should reply?'}
          </DialogTitle>
          <DialogDescription>{label}</DialogDescription>
        </DialogHeader>
        {testing ? (
          <>
            {received ? (
              <p>Message received. Your inbox is ready.</p>
            ) : (
              <p>
                {failed
                  ? 'No new message confirmed. Check your connection settings or open the inbox to try again.'
                  : 'Send a new message from another account. We’ll check for it here for two minutes.'}
              </p>
            )}
            <Button asChild>
              <Link href={'/' + channel + '-inbox/conversations?account=' + id}>
                Open inbox
              </Link>
            </Button>
          </>
        ) : (
          <>
            <select
              aria-label="Reply settings"
              className="rounded-md border bg-background p-3 text-sm"
              value={agent}
              onChange={e => setAgent(e.target.value)}
            >
              <option value="">My team · manual replies</option>
              {agents.map(a => (
                <option key={a.id} value={a.id}>
                  {a.name} · automatic replies
                </option>
              ))}
            </select>
            <p className="text-sm text-muted-foreground">
              {agent
                ? 'The selected agent will start replying automatically when you continue.'
                : 'You can enable automatic replies later in the inbox.'}
            </p>
            <Button disabled={busy} onClick={save}>
              {busy ? 'Saving…' : 'Save and test'}
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
