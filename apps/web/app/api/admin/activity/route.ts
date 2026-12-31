import { NextResponse } from 'next/server'
import { requireSuperAdmin } from '@/lib/auth/route-handler'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import {
  getActivitySummary,
  listActivity,
  listUserActivity
} from '@vibesboard/tenants'

export const runtime = 'nodejs'

/**
 * GET /api/admin/activity?view=summary|people|events
 * What people do on this platform. Super admins only.
 */
export async function GET(req: Request) {
  const auth = await requireSuperAdmin()
  if (!auth.ok) return auth.response

  const { searchParams } = new URL(req.url)
  const view = searchParams.get('view')
  const page = Math.max(1, Number.parseInt(searchParams.get('page') ?? '') || 1)
  const db = getMigrateDb()

  if (view === 'people') {
    const search = searchParams.get('search') || undefined
    return NextResponse.json(await listUserActivity(db, { search, page }))
  }

  if (view === 'events') {
    const userId = searchParams.get('userId') || undefined
    const action = searchParams.get('action') || undefined
    return NextResponse.json(await listActivity(db, { userId, action, page }))
  }

  return NextResponse.json(await getActivitySummary(db))
}
