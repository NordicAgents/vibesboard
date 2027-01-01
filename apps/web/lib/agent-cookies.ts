import { cookies, headers } from 'next/headers'
import { randomUUID } from 'crypto'
import {
  VISITOR_TOKEN_HEADER,
  signVisitorToken,
  readVisitorToken
} from '@/lib/visitor-token'

const cookieName = (agentId: string) => 'va_ext_' + agentId
const COOKIE_TTL_DAYS = 30

export async function getExternalSessionId(agentId: string) {
  const token = readVisitorToken(
    (await headers()).get(VISITOR_TOKEN_HEADER),
    agentId
  )
  return (
    token ||
    readVisitorToken((await cookies()).get(cookieName(agentId))?.value, agentId)
  )
}

export async function ensureExternalSessionId(
  agentId: string,
  opts?: { crossOrigin?: boolean }
) {
  const existing = await getExternalSessionId(agentId)
  if (existing) return existing
  const cookieStore = await cookies()
  const value = randomUUID()
  cookieStore.set({
    name: cookieName(agentId),
    value: signVisitorToken(value, agentId),
    httpOnly: true,
    sameSite: opts?.crossOrigin ? 'none' : 'lax',
    secure: true,
    maxAge: COOKIE_TTL_DAYS * 24 * 60 * 60,
    path: '/'
  })
  return value
}
