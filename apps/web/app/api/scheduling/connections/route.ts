import { NextResponse } from 'next/server'
import { requireWorkspace } from '@/lib/auth/workspace'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import { getCalendarConnections } from '@vibesboard/scheduling/connections'

export const runtime = 'nodejs'

/**
 * GET /api/scheduling/connections
 * List all calendar connections for the active tenant.
 */
export async function GET(req: Request) {
  const access = await requireWorkspace(req, 'admin')
  if (!access.ok) return access.response
  const tenantId = access.workspace.id

  const enabled = await isFeatureEnabled(tenantId, 'AGENT_ACTIONS')
  if (!enabled) {
    return NextResponse.json(
      {
        error:
          'Booking is off for this workspace. Ask your platform administrator to enable Agent Actions.'
      },
      { status: 403 }
    )
  }

  const connections = await getCalendarConnections(tenantId)

  // Strip encrypted tokens from the response
  const safe = connections.map(c => ({
    id: c.id,
    provider: c.provider,
    name: c.name,
    calendarId: c.calendarId,
    email: c.email,
    status: c.status,
    connectedBy: c.connectedBy,
    connectedAt: c.connectedAt,
    createdAt: c.createdAt
  }))

  return NextResponse.json({ connections: safe })
}
