import { requireSuperAdmin } from '@/lib/auth/route-handler'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import { signOutUser } from '@vibesboard/tenants'
import { userActionResponse } from '../../errors'

export const runtime = 'nodejs'

/** DELETE /api/admin/users/[id]/sessions — sign a person out everywhere. */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireSuperAdmin()
  if (!auth.ok) return auth.response

  const { id } = await params
  return userActionResponse(
    await signOutUser(getMigrateDb(), { actorId: auth.user.id, userId: id })
  )
}
