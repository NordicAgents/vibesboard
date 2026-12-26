import { it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { withTestDb } from '../test-utils.ts'
import {
  users,
  tenants,
  tenantMembers,
  sessions,
  mobilePushDevices,
  deviceCodes
} from '../schema/index.ts'

it('hides tokens outside the user and workspace and unregisters revoked sessions', async () => {
  await withTestDb(async ({ adminDb, appDb }) => {
    const id = randomUUID(),
      tenantId = randomUUID(),
      sessionId = randomUUID()
    await adminDb.insert(users).values({ id, email: id + '@example.org' })
    await adminDb
      .insert(tenants)
      .values({ id: tenantId, name: 'One', slug: tenantId })
    await adminDb
      .insert(tenantMembers)
      .values({ userId: id, tenantId, role: 'MEMBER' })
    await adminDb
      .insert(sessions)
      .values({
        id: sessionId,
        userId: id,
        token: randomUUID(),
        expiresAt: new Date(Date.now() + 60000)
      })
    await adminDb
      .insert(mobilePushDevices)
      .values({
        sessionId,
        userId: id,
        tenantId,
        token: 'ExpoPushToken[example]'
      })
    await adminDb
      .insert(deviceCodes)
      .values({
        id: randomUUID(),
        userCode: 'ABCD',
        deviceCode: randomUUID(),
        status: 'pending',
        expiresAt: new Date(Date.now() + 60000)
      })
    expect(await appDb.select().from(deviceCodes)).toHaveLength(0)
    const read = (user: string, workspace: string) =>
      appDb.transaction(async tx => {
        await tx.execute(
          sql`select set_config('app.current_user_id', ${user}, true), set_config('app.current_tenant_id', ${workspace}, true)`
        )
        return tx.select().from(mobilePushDevices)
      })
    expect(await read(id, tenantId)).toHaveLength(1)
    expect(await read(randomUUID(), tenantId)).toHaveLength(0)
    expect(await read(id, randomUUID())).toHaveLength(0)
    await adminDb.delete(sessions).where(eq(sessions.id, sessionId))
    expect(await adminDb.select().from(mobilePushDevices)).toHaveLength(0)
  })
})
