export type Channel = 'instagram' | 'whatsapp'
export function channelSection(path: string) {
  if (
    path === '/channels' ||
    /^\/(instagram|whatsapp)-inbox\/accounts$/.test(path)
  )
    return 'channels'
  if (
    path === '/inbox' ||
    /^\/(instagram|whatsapp)-inbox\/conversations$/.test(path)
  )
    return 'inbox'
  return null
}
export function inboxLink(channel: Channel, account?: string) {
  const params = new URLSearchParams({ channel })
  if (account) params.set('account', account)
  return '/inbox?' + params
}
export function connectionSummary(
  accounts: { status: string; webhookSubscribed: boolean }[]
) {
  const ready = accounts.filter(
    a => a.status === 'active' && a.webhookSubscribed
  ).length
  return { ready, issues: accounts.length - ready }
}
