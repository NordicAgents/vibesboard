import { sealSecret, unsealSecret } from '@vibesboard/utils/secret-box'
type Owner = { userId: string; tenantId: string; channel: string }
export function issueChoice(owner: Owner, asset: unknown) {
  return sealSecret(
    JSON.stringify({
      purpose: 'channel-selection',
      ...owner,
      asset,
      expires: Date.now() + 600000
    })
  )
}
export function readChoice<T>(ticket: string, owner: Owner): T {
  try {
    if (ticket.startsWith('v1:')) {
      const data = JSON.parse(unsealSecret(ticket))
      if (
        data.purpose === 'channel-selection' &&
        data.expires > Date.now() &&
        data.userId === owner.userId &&
        data.tenantId === owner.tenantId &&
        data.channel === owner.channel
      )
        return data.asset
    }
  } catch {
    /* Treat invalid and expired selections alike. */
  }
  throw new Error('This selection has expired. Please connect again.')
}
