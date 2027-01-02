import { auth } from '@/auth'
import { getActiveTenant } from '@/lib/tenant-context'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import { redirect } from 'next/navigation'
import { PersistentSidebarLayout } from '@/components/layouts/persistent-sidebar-layout'
import SharedInbox from '@/components/shared-inbox/shared-inbox'

export default async function InboxPage({
  searchParams
}: {
  searchParams: Promise<{ channel?: string; account?: string }>
}) {
  const session = await auth()
  if (!session?.user) redirect('/sign-in')
  const tenantId = await getActiveTenant(session.user.id)
  if (!tenantId) redirect('/agents')
  const [whatsapp, instagram] = await Promise.all([
    isFeatureEnabled(tenantId, 'WHATSAPP_INBOX'),
    isFeatureEnabled(tenantId, 'INSTAGRAM_INBOX')
  ])
  if (!whatsapp && !instagram) redirect('/agents')
  const { channel, account } = await searchParams
  const initialChannel =
    (channel === 'whatsapp' && whatsapp) ||
    (channel === 'instagram' && instagram)
      ? channel
      : undefined
  const initialAccount =
    initialChannel && typeof account === 'string' ? account : undefined
  return (
    <PersistentSidebarLayout userId={session.user.id}>
      <SharedInbox
        key={JSON.stringify([tenantId, initialChannel, initialAccount])}
        tenantId={tenantId}
        whatsapp={whatsapp}
        instagram={instagram}
        initialChannel={initialChannel}
        initialAccount={initialAccount}
      />
    </PersistentSidebarLayout>
  )
}
