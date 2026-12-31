import { cookies, headers } from 'next/headers'
import { z } from 'zod'
import {
  signToken,
  verifyToken,
  ACCESS_TOKEN_TTL_MS
} from '@vibesboard/ai/access-gate-crypto'
import { ACCESS_TOKEN_HEADER } from '@/lib/visitor-token'

export {
  hashPassword,
  verifyPassword,
  generateCode
} from '@vibesboard/ai/access-gate-crypto'

export {
  createInviteCode,
  listInviteCodes,
  revokeInviteCode,
  redeemInviteCode,
  type InviteCodeError
} from '@vibesboard/agents/invite-codes'

// ─── Request schemas ────────────────────────────────────────────────────────

export const setPasswordSchema = z.object({
  password: z.string().min(1).max(200)
})

// ─── Session cookie (HMAC-signed, session-scoped) ────────────────────────────

function cookieName(agentId: string) {
  return `va_access_${agentId}`
}

export async function setAccessCookie(
  agentId: string,
  opts?: { crossOrigin?: boolean }
): Promise<string> {
  const cookieStore = await cookies()
  const token = signToken(agentId)
  cookieStore.set({
    name: cookieName(agentId),
    value: token,
    httpOnly: true,
    secure: true,
    sameSite: opts?.crossOrigin ? 'none' : 'lax',
    path: '/',
    // Match the signed token's TTL so the browser also drops the cookie when it
    // expires, rather than keeping a value the server will now reject anyway.
    maxAge: Math.floor(ACCESS_TOKEN_TTL_MS / 1000)
  })
  return token
}

export async function hasValidAccessCookie(agentId: string): Promise<boolean> {
  // The website widget sends the same signed grant in a header, because
  // browsers may block its cookie there.
  const headerToken = (await headers()).get(ACCESS_TOKEN_HEADER)
  if (headerToken && verifyToken(headerToken, agentId)) return true

  const cookieStore = await cookies()
  const token = cookieStore.get(cookieName(agentId))?.value
  if (!token) return false
  return verifyToken(token, agentId)
}
