import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { requireWorkspace } from '@/lib/auth/workspace'
import { auth } from '@vibesboard/adapter-better-auth'
import { withDb } from '@vibesboard/adapter-postgres/client'
import { mobilePushDevices as devices } from '@vibesboard/adapter-postgres/schema'
import { withTenant } from '@vibesboard/adapter-postgres/tenant-context'

const registration = z.object({
  token: z
    .string()
    .max(256)
    .regex(/^(?:Expo|Exponent)PushToken\[[\w-]+\]$/)
})

async function handle(request: Request) {
  if (!new URL(request.url).searchParams.has('tenant_id'))
    return new Response(null, { status: 400 })
  const access = await requireWorkspace(request)
  if (!access.ok) return access.response
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session || session.user.id !== access.user.id)
    return new Response(null, { status: 401 })

  const tenantId = access.workspace.id
  const userId = access.user.id
  const sessionId = session.session.id
  const where = and(
    eq(devices.sessionId, sessionId),
    eq(devices.userId, userId),
    eq(devices.tenantId, tenantId)
  )
  const available = process.env.MOBILE_PUSH_ENABLED === 'true'
  let token: string | undefined
  if (request.method === 'PUT' || request.method === 'PATCH') {
    if (!available)
      return Response.json(
        { error: 'Alerts are disabled on this server.' },
        { status: 403 }
      )
    const result = registration.safeParse(
      await request.json().catch(() => null)
    )
    if (!result.success)
      return Response.json(
        { error: 'Invalid notification token' },
        { status: 400 }
      )
    token = result.data.token
  }
  return withTenant({ tenantId, userId, isSuperAdmin: false }, () =>
    withDb(async tx => {
      if (token && request.method === 'PATCH') {
        await tx.update(devices).set({ token }).where(where)
      } else if (token) {
        await tx
          .insert(devices)
          .values({ tenantId, userId, sessionId, token })
          .onConflictDoUpdate({
            target: [devices.tenantId, devices.sessionId],
            set: { token }
          })
      } else if (request.method === 'DELETE') {
        await tx.delete(devices).where(where)
      }
      const [row] = await tx
        .select({ id: devices.sessionId })
        .from(devices)
        .where(where)
        .limit(1)
      return Response.json(
        { available, enabled: Boolean(row) },
        { headers: { 'Cache-Control': 'private, no-store' } }
      )
    })
  )
}

export const GET = handle
export const PUT = handle
export const DELETE = handle
export const PATCH = handle
