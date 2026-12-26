import { NextResponse } from 'next/server'
import { z } from 'zod'

import { requireWorkspace } from '@/lib/auth/workspace'
import {
  listNotifications,
  markNotificationsRead
} from '@vibesboard/agents/notifications-db'

export const runtime = 'nodejs'

/**
 * GET /api/notifications?unread=true&limit=20
 * List notifications for the user's active tenant.
 */
export async function GET(req: Request) {
  const access = await requireWorkspace(req)
  if (!access.ok) return access.response
  const tenantId = access.workspace.id

  const url = new URL(req.url)
  const unreadOnly = url.searchParams.get('unread') === 'true'
  const requested = Number(url.searchParams.get('limit') || '20')
  const limit =
    Number.isInteger(requested) && requested > 0 ? Math.min(requested, 50) : 20

  const notifications = await listNotifications(tenantId, { limit, unreadOnly })

  return NextResponse.json({ notifications })
}

const markReadSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(50)
})

/**
 * PATCH /api/notifications
 * Mark notifications as read.
 */
export async function PATCH(req: Request) {
  const access = await requireWorkspace(req)
  if (!access.ok) return access.response
  const tenantId = access.workspace.id

  const body = await req.json().catch(() => null)
  const parsed = markReadSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid request', details: parsed.error.flatten() },
      { status: 422 }
    )
  }

  await markNotificationsRead(tenantId, parsed.data.ids)

  return NextResponse.json({ ok: true })
}
