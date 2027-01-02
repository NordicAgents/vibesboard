import { redirect } from 'next/navigation'
import { inboxLink } from '@/lib/channel-navigation'

export default async function LegacyInbox({
  searchParams
}: {
  searchParams: Promise<{ account?: string }>
}) {
  const { account } = await searchParams
  redirect(
    inboxLink('instagram', typeof account === 'string' ? account : undefined)
  )
}
