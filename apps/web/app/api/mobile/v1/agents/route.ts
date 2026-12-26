import { asc, eq } from 'drizzle-orm'
import { requireWorkspace } from '@/lib/auth/workspace'
import { withDb } from '@vibesboard/adapter-postgres/client'
import { agents } from '@vibesboard/adapter-postgres/schema'
import { withTenant } from '@vibesboard/adapter-postgres/tenant-context'

// The inbox picker only needs the directory. Keep instructions, integrations
// and source material out of this response even for workspace administrators.
export async function GET(request: Request) {
  const access = await requireWorkspace(request)
  if (!access.ok) return access.response
  const tenantId = access.workspace.id
  const rows = await withTenant(
    { tenantId, userId: access.user.id, isSuperAdmin: false },
    () =>
      withDb(tx =>
        tx
          .select({
            id: agents.id,
            name: agents.name,
            totalResponseCount: agents.totalResponseCount
          })
          .from(agents)
          .where(eq(agents.tenantId, tenantId))
          .orderBy(asc(agents.name), asc(agents.id))
      )
  )
  return Response.json(
    { agents: rows },
    { headers: { 'Cache-Control': 'private, no-store' } }
  )
}
