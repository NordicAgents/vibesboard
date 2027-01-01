import { cookies, headers } from 'next/headers'
import { randomUUID } from 'crypto'
import { VISITOR_TOKEN_HEADER, readVisitorToken } from '@/lib/visitor-token'

const COOKIE_NAME = 'va_ext'
const COOKIE_TTL_DAYS = 30

export async function getExternalSessionId() {
  const token = readVisitorToken((await headers()).get(VISITOR_TOKEN_HEADER))
  return token || (await cookies()).get(COOKIE_NAME)?.value
}

export async function ensureExternalSessionId(opts?: {
  crossOrigin?: boolean
}) {
  const fromToken = readVisitorToken(
    (await headers()).get(VISITOR_TOKEN_HEADER)
  )
  if (fromToken) return fromToken

  const cookieStore = await cookies()
  const existing = cookieStore.get(COOKIE_NAME)?.value

  if (existing) {
    return existing
  }

  const value = randomUUID()
  cookieStore.set({
    name: COOKIE_NAME,
    value,
    httpOnly: true,
    sameSite: opts?.crossOrigin ? 'none' : 'lax',
    secure: true,
    maxAge: COOKIE_TTL_DAYS * 24 * 60 * 60,
    path: '/'
  })
  return value
}
