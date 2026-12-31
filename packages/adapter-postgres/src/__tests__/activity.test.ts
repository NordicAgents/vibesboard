import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { uuidv7 } from 'uuidv7'
import { sql } from 'drizzle-orm'
import { withTestDb } from '../test-utils.ts'
import { activityEvents, users } from '../schema/index.ts'
import { recordActivity } from '../activity.ts'

async function seedUser(db: any) {
  const id = uuidv7()
  await db.insert(users).values({ id, email: `${id}@test.local` })
  return id
}

beforeEach(() => {
  vi.stubEnv('VIBESBOARD_MULTI_TENANT', 'true')
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe('recordActivity', () => {
  it('stores the action and who did it', async () => {
    await withTestDb(async ({ adminDb }) => {
      const userId = await seedUser(adminDb)
      await recordActivity(adminDb, { action: 'agent.created', userId })
      const rows = await adminDb.select().from(activityEvents)
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ action: 'agent.created', userId })
    })
  })

  it('records nothing on a self-hosted install', async () => {
    vi.stubEnv('VIBESBOARD_MULTI_TENANT', '')
    await withTestDb(async ({ adminDb }) => {
      const userId = await seedUser(adminDb)
      await recordActivity(adminDb, { action: 'agent.created', userId })
      expect(await adminDb.select().from(activityEvents)).toHaveLength(0)
    })
  })

  it('never fails the request that triggered it', async () => {
    await withTestDb(async ({ adminDb }) => {
      await expect(
        recordActivity(adminDb, { action: 'agent.created', userId: uuidv7() })
      ).resolves.toBeUndefined()
    })
  })

  it('forgets events past the retention period when someone signs in', async () => {
    vi.stubEnv('ACTIVITY_RETENTION_DAYS', '30')
    await withTestDb(async ({ adminDb }) => {
      const userId = await seedUser(adminDb)
      await adminDb.insert(activityEvents).values({
        id: uuidv7(),
        userId,
        action: 'page.viewed',
        createdAt: new Date(Date.now() - 31 * 86_400_000)
      })
      await recordActivity(adminDb, { action: 'user.signed_in', userId })
      const rows = await adminDb.select().from(activityEvents)
      expect(rows.map(r => r.action)).toEqual(['user.signed_in'])
    })
  })

  it('is invisible to the application database role', async () => {
    await withTestDb(async ({ adminDb, appDb }) => {
      const userId = await seedUser(adminDb)
      await recordActivity(adminDb, { action: 'agent.created', userId })
      const seen = await appDb.execute(sql`select * from activity_events`)
      expect(seen).toHaveLength(0)
    })
  })
})
