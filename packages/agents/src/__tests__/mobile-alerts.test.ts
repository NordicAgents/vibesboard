import { randomUUID } from 'node:crypto'
import { sql, eq } from 'drizzle-orm'
import { afterEach, expect, it, vi } from 'vitest'
import { withTestDb } from '@vibesboard/adapter-postgres/test-utils'
import type { Db } from '@vibesboard/adapter-postgres/client'
import {
  users,
  tenants,
  tenantMembers,
  sessions,
  mobilePushDevices,
  mobilePushQueue,
  agents,
  conversations
} from '@vibesboard/adapter-postgres/schema'
import { createInAppNotification } from '../notifications-db.ts'
import { runMobileAlerts } from '../mobile-alerts.ts'

afterEach(() => {
  vi.unstubAllEnvs()
})

async function seed(db: Db) {
  vi.stubEnv('MOBILE_PUSH_ENABLED', 'true')
  vi.stubEnv('EXPO_ACCESS_TOKEN', 'key')
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://example.org')
  const userId = randomUUID(),
    tenantId = randomUUID(),
    agentId = randomUUID(),
    conversationId = randomUUID()
  await db.insert(users).values({ id: userId, email: userId + '@example.org' })
  await db
    .insert(tenants)
    .values({ id: tenantId, name: 'Team', slug: tenantId })
  await db.insert(tenantMembers).values({ userId, tenantId, role: 'MEMBER' })
  await db.insert(agents).values({
    id: agentId,
    tenantId,
    userId,
    name: 'Widget',
    slug: 'widget',
    notificationConfig: {
      enabled: true,
      events: ['handoff'],
      inApp: { enabled: true },
      email: { enabled: false },
      webhook: { enabled: false }
    }
  })
  await db
    .insert(conversations)
    .values({ id: conversationId, agentId, tenantId })
  for (let i = 0; i < 2; i++) {
    const sessionId = randomUUID()
    await db.insert(sessions).values({
      id: sessionId,
      userId,
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 3600000)
    })
    await db
      .insert(mobilePushDevices)
      .values({ tenantId, sessionId, userId, token: 'ExpoPushToken[phone]' })
  }
  await createInAppNotification(
    { agentId, tenantId, conversationId, event: 'handoff', summary: 'private' },
    db
  )
  return { tenantId, userId, agentId }
}

it('queues once per device, hides the outbox, leases a send only once and reconciles receipts', async () => {
  await withTestDb(async ({ adminDb, appDb }) => {
    await seed(adminDb)
    expect(await adminDb.select().from(mobilePushQueue)).toHaveLength(1)
    expect(await appDb.select().from(mobilePushQueue)).toHaveLength(0)
    const send = vi.fn(async () =>
      Response.json({ data: [{ id: 'A', status: 'ok' }] })
    )
    await Promise.all([
      runMobileAlerts(adminDb, send),
      runMobileAlerts(adminDb, send)
    ])
    expect(send).toHaveBeenCalledTimes(1)
    expect(await adminDb.select().from(mobilePushQueue)).toMatchObject([
      { ticketId: 'A', attempts: 1 }
    ])
    await adminDb.update(mobilePushQueue).set({ dueAt: sql`now()` })
    const receipt = vi.fn(async () =>
      Response.json({
        data: {
          A: { status: 'error', details: { error: 'DeviceNotRegistered' } }
        }
      })
    )
    await runMobileAlerts(adminDb, receipt)
    expect(receipt).toHaveBeenCalledTimes(1)
    expect(await adminDb.select().from(mobilePushDevices)).toHaveLength(0)
    expect(await adminDb.select().from(mobilePushQueue)).toHaveLength(0)
  })
})
it('drops work when editor access is revoked between attempts', async () => {
  await withTestDb(async ({ adminDb }) => {
    const { agentId } = await seed(adminDb)
    const send = vi.fn(async () => new Response(null, { status: 503 }))
    await runMobileAlerts(adminDb, send)
    await adminDb.update(mobilePushQueue).set({ dueAt: sql`now()` })
    await adminDb
      .update(agents)
      .set({ userId: null })
      .where(eq(agents.id, agentId))
    await runMobileAlerts(adminDb, send)
    expect(send).toHaveBeenCalledTimes(1)
    expect(await adminDb.select().from(mobilePushQueue)).toHaveLength(0)
  })
})
it('never removes a rotated registration in response to an old ticket', async () => {
  await withTestDb(async ({ adminDb }) => {
    await seed(adminDb)
    await runMobileAlerts(adminDb, async () => {
      await adminDb
        .update(mobilePushDevices)
        .set({ token: 'ExpoPushToken[rotated]' })
      return Response.json({
        data: [{ status: 'error', details: { error: 'DeviceNotRegistered' } }]
      })
    })
    expect(await adminDb.select().from(mobilePushDevices)).toHaveLength(2)
    expect(await adminDb.select().from(mobilePushQueue)).toHaveLength(0)
  })
})
it('cancels queued work when a membership is removed', async () => {
  await withTestDb(async ({ adminDb }) => {
    const { userId } = await seed(adminDb)
    await adminDb.delete(tenantMembers).where(eq(tenantMembers.userId, userId))
    expect(await adminDb.select().from(mobilePushQueue)).toHaveLength(0)
  })
})
