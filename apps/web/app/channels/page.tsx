import Link from 'next/link'
import { auth } from '@/auth'
import { getActiveTenant } from '@/lib/tenant-context'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import { Instagram, MessageSquare, ArrowRight } from 'lucide-react'
import { PageHeader } from '@/components/ui/page-header'
export default async function Channels() {
  const session = await auth()
  const tenant = session?.user && (await getActiveTenant(session.user.id))
  if (!tenant) return null
  const choices = [
    {
      title: 'WhatsApp',
      icon: MessageSquare,
      enabled: await isFeatureEnabled(tenant, 'WHATSAPP_INBOX'),
      text: 'Connect a business number. Have your phone ready for verification.'
    },
    {
      title: 'Instagram',
      icon: Instagram,
      enabled: await isFeatureEnabled(tenant, 'INSTAGRAM_INBOX'),
      text: 'Receive direct messages from a Business or Creator account.'
    }
  ].filter(c => c.enabled)
  return (
    <main className="container max-w-4xl py-8">
      <PageHeader
        title="Channels"
        description="Connect an account, choose who replies and send a test message."
      />
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {choices.map(({ title, text, icon: Icon }) => (
          <Link
            className="rounded-xl border p-6 hover:bg-muted"
            key={title}
            href={'/' + title.toLowerCase() + '-inbox/accounts'}
          >
            <Icon className="mb-5 size-6" />
            <h2 className="font-semibold">{title}</h2>
            <p className="mt-2 text-sm text-muted-foreground">{text}</p>
            <span className="mt-6 flex items-center gap-2 text-sm font-medium">
              Connect or manage <ArrowRight className="size-4" />
            </span>
          </Link>
        ))}
      </div>
      {!choices.length && (
        <p>Ask your workspace administrator to enable a messaging channel.</p>
      )}
    </main>
  )
}
