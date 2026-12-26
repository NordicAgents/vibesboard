import { requireWorkspace } from '@/lib/auth/workspace'
import { listUpcomingBookings } from '@vibesboard/scheduling/bookings'
import { isFeatureEnabled } from '@vibesboard/policy/features'

export async function GET(request: Request) {
  const access = await requireWorkspace(request)
  if (!access.ok) return access.response

  const tenantId = access.workspace.id
  if (!(await isFeatureEnabled(tenantId, 'AGENT_ACTIONS'))) {
    return Response.json({ error: 'Scheduling is disabled' }, { status: 403 })
  }
  const bookings = await listUpcomingBookings(tenantId)
  return Response.json(
    { bookings },
    {
      headers: { 'Cache-Control': 'private, no-store' }
    }
  )
}
