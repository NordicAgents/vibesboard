import { NextResponse } from 'next/server'
import { requireSuperAdmin } from '@/lib/auth/route-handler'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import { setUserAccess } from '@vibesboard/tenants'
import { userActionResponse } from '../errors'

export const runtime = 'nodejs'

/** PATCH /api/admin/users/[id] `{ disabled }` — block or restore an account. */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdmin()
  if (!auth.ok) return auth.response

  const body = await req.json().catch(() => null)
  if (typeof body?.disabled !== 'boolean') {
    return NextResponse.json(
      { error: 'Send { "disabled": true } or false' },
      { status: 400 }
    )
  }

  const { id } = await params
  return userActionResponse(
    await setUserAccess(getMigrateDb(), {
      actorId: auth.user.id,
      userId: id,
      disabled: body.disabled
    })
  )
}
