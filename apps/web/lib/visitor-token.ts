import { createHmac, timingSafeEqual } from 'crypto'
import { isUuid } from '@vibesboard/utils'
import { getRateLimitSalt } from '@vibesboard/policy/rate-limit'

/**
 * Proof of which visitor is chatting, for browsers that refuse our cookie.
 *
 * On somebody else's website the chat runs in an iframe, where Safari and
 * others drop third-party cookies. The iframe keeps this token instead and
 * sends it back in a header. It is signed, so a visitor cannot name another
 * visitor's id to read their chat.
 */
export const VISITOR_TOKEN_HEADER = 'x-visitor-token'
export const ACCESS_TOKEN_HEADER = 'x-access-token'

const TTL_MS = 30 * 24 * 60 * 60 * 1000

function sign(payload: string): Buffer {
  return createHmac('sha256', getRateLimitSalt())
    .update(`visitor-token:${payload}`)
    .digest()
}

export function signVisitorToken(
  visitorId: string,
  agentId: string,
  now = Date.now()
): string {
  const payload = `${visitorId}.${now + TTL_MS}`
  return `${payload}.${sign(agentId + ':' + payload).toString('base64url')}`
}

export function readVisitorToken(
  token: string | null | undefined,
  agentId: string,
  now = Date.now()
): string | null {
  const [visitorId, expires, signature, extra] = (token ?? '').split('.')
  if (!visitorId || !expires || !signature || extra !== undefined) return null
  const expected = sign(`${agentId}:${visitorId}.${expires}`)
  const actual = Buffer.from(signature, 'base64url')
  if (actual.length !== expected.length) return null
  if (!timingSafeEqual(actual, expected)) return null
  if (!(Number(expires) > now) || !isUuid(visitorId)) return null
  return visitorId
}
