import { createHash, timingSafeEqual } from 'node:crypto'
import { runMobileAlerts } from '@vibesboard/agents/mobile-alerts'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 55

// Scheduler receives a dedicated random token. This route cannot be invoked
// with the credentials of another cron task, a browser session or mobile auth.
function authorized(request: Request) {
  const expected = process.env.MOBILE_PUSH_WORKER_SHA256 ?? ''
  const key = request.headers.get('x-push-worker-token') ?? ''
  if (!/^[0-9a-f]{64}$/.test(expected) || !/^[0-9a-f]{64}$/.test(key))
    return false
  return timingSafeEqual(
    createHash('sha256').update(key).digest(),
    Buffer.from(expected, 'hex')
  )
}

export async function POST(request: Request) {
  if (!authorized(request)) return new Response(null, { status: 401 })
  if (process.env.MOBILE_PUSH_ENABLED !== 'true')
    return new Response(null, { status: 204 })
  try {
    return Response.json(await runMobileAlerts(), {
      headers: { 'Cache-Control': 'no-store' }
    })
  } catch {
    console.error('[push] Could not complete the delivery pass')
    return new Response(null, { status: 503 })
  }
}
