import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/route-handler'
import { trackActivity } from '@/lib/activity'
import { normaliseActivityPath } from '@/lib/activity-path'

export const runtime = 'nodejs'

/**
 * POST /api/activity — a signed-in browser reporting which screen it opened.
 * Always answers 204: tracking must never surface as an error to the person.
 */
export async function POST(request: Request) {
  const done = new NextResponse(null, { status: 204 })

  const body = await request.json().catch(() => null)
  const detail =
    typeof body?.path === 'string' ? normaliseActivityPath(body.path) : null
  if (!detail) return done

  const auth = await requireAuth()
  if (!auth.ok) return done

  await trackActivity({ action: 'page.viewed', userId: auth.user.id, detail })
  return done
}
