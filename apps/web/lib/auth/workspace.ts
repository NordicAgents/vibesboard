import { isUuid } from '@vibesboard/utils'
import { requireAuth } from '@/lib/auth/route-handler'
import { getActiveTenant, listUserWorkspaces } from '@/lib/tenant-context'

/**
 * Mobile clients select a workspace per request. Web clients may still use
 * the active workspace cookie. Neither selection grants access on its own.
 */
export async function requireWorkspace(
  request: Request,
  access: 'member' | 'admin' = 'member'
) {
  const session = await requireAuth()
  if (!session.ok) return session

  const requested = new URL(request.url).searchParams.getAll('tenant_id')
  const tenantId = requested[0] ?? (await getActiveTenant(session.user.id))
  if (requested.length > 1 || !isUuid(tenantId)) {
    return {
      ok: false as const,
      response: Response.json({ error: 'Invalid workspace' }, { status: 400 })
    }
  }
  const [workspace] = await listUserWorkspaces(session.user.id, tenantId)
  if (
    !workspace ||
    (access === 'admin' &&
      workspace.role !== 'TENANT_ADMIN' &&
      workspace.role !== 'SUPER_ADMIN')
  ) {
    return {
      ok: false as const,
      response: Response.json({ error: 'Forbidden' }, { status: 403 })
    }
  }
  return { ok: true as const, user: session.user, workspace }
}
