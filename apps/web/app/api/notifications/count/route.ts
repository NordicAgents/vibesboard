import { NextResponse } from 'next/server'

import { requireWorkspace } from '@/lib/auth/workspace'
import { countUnreadNotifications } from '@vibesboard/agents/notifications-db'

export const runtime = 'nodejs'

/**
 * GET /api/notifications/count
 * Return unread notification count for the user's active tenant.
 */
export async function GET(req: Request) {
  const access = await requireWorkspace(req)
  if (!access.ok) return access.response
  const tenantId = access.workspace.id

  const count = await countUnreadNotifications(tenantId)

  return NextResponse.json({ count })
}
