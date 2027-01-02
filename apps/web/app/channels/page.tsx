import Link from 'next/link'
import { auth } from '@/auth'
import { getActiveTenant } from '@/lib/tenant-context'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import { listInboxAccounts as listWhatsApp } from '@vibesboard/channel-whatsapp/accounts'
import { listInboxAccounts as listInstagram } from '@vibesboard/channel-instagram/accounts'
import {
  Instagram,
  MessageCircle,
  ArrowUpRight,
  CircleCheck,
  CircleAlert,
  Inbox,
  SlidersHorizontal,
  Plus
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  connectionSummary,
  inboxLink,
  type Channel
} from '@/lib/channel-navigation'

async function channelAccounts(tenant: string, channel: Channel) {
  const rows =
    channel === 'instagram'
      ? await listInstagram(tenant)
      : await listWhatsApp(tenant)
  return rows.map(a => ({
    id: a.id,
    status: a.status,
    webhookSubscribed: a.webhookSubscribed,
    label:
      'pageName' in a
        ? a.instagramUsername
          ? '@' + a.instagramUsername
          : a.pageName || 'Instagram'
        : a.displayPhoneNumber || a.businessName,
    automatic: !!a.assignedAgentId && a.agentAutoReply !== false
  }))
}
async function Connection({
  tenant,
  channel
}: {
  tenant: string
  channel: Channel
}) {
  const ig = channel === 'instagram'
  if (
    !(await isFeatureEnabled(tenant, ig ? 'INSTAGRAM_INBOX' : 'WHATSAPP_INBOX'))
  )
    return null
  const accounts = await channelAccounts(tenant, channel).catch(() => null)
  const { ready, issues } = connectionSummary(accounts ?? [])
  const name = ig ? 'Instagram' : 'WhatsApp'
  const Icon = ig ? Instagram : MessageCircle
  const path = '/' + channel + '-inbox/accounts'
  return (
    <section className="overflow-hidden rounded-2xl border bg-card">
      <div className="flex flex-wrap items-center gap-4 p-5 sm:p-6">
        <div
          className={
            ig
              ? 'rounded-xl bg-pink-500/10 p-3 text-pink-600 dark:text-pink-400'
              : 'rounded-xl bg-emerald-500/10 p-3 text-emerald-700 dark:text-emerald-400'
          }
        >
          <Icon className="size-6" />
        </div>
        <div className="min-w-40 flex-1">
          <h2 className="text-lg font-semibold tracking-tight">{name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {!accounts
              ? 'Could not load accounts. Open settings to retry.'
              : accounts.length
                ? [
                    ready ? ready + ' connected' : '',
                    issues === 1
                      ? '1 needs attention'
                      : issues
                        ? issues + ' need attention'
                        : ''
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : ig
                  ? 'Receive DMs from a Business or Creator account.'
                  : 'Connect your business number to receive messages.'}
          </p>
        </div>
        <Button variant={accounts?.length ? 'outline' : 'default'} asChild>
          <Link
            href={path}
            aria-label={
              (accounts?.length || !accounts ? 'Manage ' : 'Connect ') + name
            }
          >
            {accounts?.length || !accounts ? (
              <>
                <SlidersHorizontal className="mr-2 size-4" />
                Manage
              </>
            ) : (
              <>
                <Plus className="mr-2 size-4" />
                Connect
              </>
            )}
          </Link>
        </Button>
      </div>
      {accounts?.map(a => {
        const ok = a.status === 'active' && a.webhookSubscribed
        return (
          <div
            key={a.id}
            className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t bg-muted/20 px-5 py-4 sm:px-6"
          >
            <div className="min-w-0 flex-auto">
              <p className="text-sm font-medium break-all">{a.label}</p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                {ok ? (
                  <>
                    <CircleCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                    Connected ·{' '}
                    {a.automatic ? 'Agent replies' : 'Manual replies'}
                  </>
                ) : (
                  <>
                    <CircleAlert className="size-3.5 text-amber-500" />
                    {a.status === 'active'
                      ? 'Check message delivery'
                      : 'Reconnect account'}
                  </>
                )}
              </p>
            </div>
            {a.status === 'active' && (
              <div className="flex flex-wrap items-center gap-5 text-sm font-medium">
                <Link
                  className="text-muted-foreground hover:text-foreground"
                  href={path + '?setup=' + encodeURIComponent(a.id)}
                >
                  Set up &amp; test
                </Link>
                <Link
                  className="inline-flex items-center gap-1 hover:underline"
                  href={inboxLink(channel, a.id)}
                >
                  Inbox <ArrowUpRight className="size-4" />
                </Link>
              </div>
            )}
          </div>
        )
      })}
    </section>
  )
}
export default async function Channels() {
  const session = await auth()
  const tenant = session?.user && (await getActiveTenant(session.user.id))
  if (!tenant) return null
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl space-y-5 px-5 py-8 sm:px-9 sm:py-12">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Channels</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Connect accounts, choose who replies and test message delivery.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/inbox">
              <Inbox className="mr-2 size-4" />
              Open inbox
            </Link>
          </Button>
        </div>
        <Connection tenant={tenant} channel="whatsapp" />
        <Connection tenant={tenant} channel="instagram" />
      </div>
    </div>
  )
}
