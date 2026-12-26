import { NextResponse } from 'next/server'
import { requireWorkspace } from '@/lib/auth/workspace'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import {
  getCalendarConnection,
  deleteCalendarConnection
} from '@vibesboard/scheduling/connections'
import { disableAgentsForConnection } from '@vibesboard/agents/server'

export const runtime = 'nodejs'

/**
 * DELETE /api/scheduling/connections/[id]
 * Remove a calendar connection.
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: connectionId } = await params
  const access = await requireWorkspace(req, 'admin')
  if (!access.ok) return access.response
  const tenantId = access.workspace.id

  const enabled = await isFeatureEnabled(tenantId, 'AGENT_ACTIONS')
  if (!enabled) {
    return NextResponse.json(
      { error: 'Scheduling feature is not enabled' },
      { status: 403 }
    )
  }

  const connection = await getCalendarConnection(tenantId, connectionId)
  if (!connection) {
    return NextResponse.json({ error: 'Connection not found' }, { status: 404 })
  }

  await deleteCalendarConnection(tenantId, connectionId)

  // Disable any agents that referenced this connection so they don't silently
  // hold a dead reference — owner sees the toggle is off and knows to reconnect.
  await disableAgentsForConnection(tenantId, connectionId).catch(err =>
    console.error(
      '[connections/delete] Failed to disable agents for connection:',
      err
    )
  )

  return NextResponse.json({ success: true })
}
