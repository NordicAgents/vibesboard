import { NextResponse } from 'next/server'
import type { UserActionResult } from '@vibesboard/tenants'

const FAILURES = {
  NOT_FOUND: [404, 'That account no longer exists'],
  SELF: [400, 'You cannot do this to your own account'],
  SUPER_ADMIN: [409, 'A super admin cannot be disabled here']
} as const

export function userActionResponse(result: UserActionResult) {
  if (result.ok) return NextResponse.json({ success: true })
  const [status, error] = FAILURES[result.code]
  return NextResponse.json({ error }, { status })
}
