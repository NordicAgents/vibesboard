import { describe, expect, it } from 'vitest'
import { uuidv7 } from 'uuidv7'
import { withTestDb } from '@vibesboard/adapter-postgres/test-utils'
import { activityEvents, users } from '@vibesboard/adapter-postgres/schema'
import {
  getActivitySummary,
  listActivity,
  listUserActivity
} from '../activity-report.ts'

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000)

async function seed(db: any) {
  const ana = uuidv7()
  const bo = uuidv7()
  await db.insert(users).values([
    { id: ana, email: 'ana@acme.test', createdAt: daysAgo(3) },
    { id: bo, email: 'bo_b@acme.test', createdAt: daysAgo(90) }
  ])
  const event = (
    userId: string,
    action: string,
    ago: number,
    detail?: string
  ) => ({ id: uuidv7(), userId, action, detail, createdAt: daysAgo(ago) })
  await db
    .insert(activityEvents)
    .values([
      event(ana, 'page.viewed', 0, '/agents'),
      event(ana, 'page.viewed', 0, '/agents'),
      event(ana, 'agent.created', 2),
      event(bo, 'page.viewed', 10, '/settings/tenant'),
      event(bo, 'user.signed_in', 45)
    ])
  return { ana, bo }
}

describe('getActivitySummary', () => {
  it('counts active people, what they did and which screens they used', async () => {
    await withTestDb(async ({ adminDb }) => {
      await seed(adminDb)
      const summary = await getActivitySummary(adminDb)

      expect(summary.activeUsers).toEqual({ day: 1, week: 1, month: 2 })
      expect(summary.funnel).toEqual({
        signedUp: 1,
        createdAgent: 0,
        tested: 0,
        reachedVisitor: 0
      })
      expect(summary.actions).toEqual([
        { action: 'agent.created', count: 1, users: 1 }
      ])
      expect(summary.pages).toEqual([
        { path: '/agents', views: 2, users: 1 },
        { path: '/settings/tenant', views: 1, users: 1 }
      ])
    })
  })

  it('is all zeros on an empty database', async () => {
    await withTestDb(async ({ adminDb }) => {
      const summary = await getActivitySummary(adminDb)
      expect(summary.activeUsers).toEqual({ day: 0, week: 0, month: 0 })
      expect(summary.funnel.signedUp).toBe(0)
      expect(summary.actions).toEqual([])
    })
  })
})

describe('listActivity', () => {
  it('returns newest first with the person, and filters and pages', async () => {
    await withTestDb(async ({ adminDb }) => {
      const { bo } = await seed(adminDb)

      const all = await listActivity(adminDb, { limit: 2 })
      expect(all.total).toBe(5)
      expect(all.events).toHaveLength(2)
      expect(all.events[0]).toMatchObject({
        action: 'page.viewed',
        email: 'ana@acme.test'
      })

      const onlyBo = await listActivity(adminDb, { userId: bo })
      expect(onlyBo.total).toBe(2)

      const created = await listActivity(adminDb, { action: 'agent.created' })
      expect(created.total).toBe(1)
    })
  })

  it('treats a malformed user filter as matching nobody', async () => {
    await withTestDb(async ({ adminDb }) => {
      await seed(adminDb)
      const res = await listActivity(adminDb, { userId: 'not-a-uuid' })
      expect(res).toEqual({ events: [], total: 0 })
    })
  })
})

describe('listUserActivity', () => {
  it('lists people with when they were last seen', async () => {
    await withTestDb(async ({ adminDb }) => {
      const { ana } = await seed(adminDb)
      const res = await listUserActivity(adminDb, {})
      expect(res.total).toBe(2)
      expect(res.users[0]).toMatchObject({
        id: ana,
        email: 'ana@acme.test',
        agents: 0,
        actions30d: 3
      })
      expect(res.users[0].lastSeen).not.toBeNull()
    })
  })

  it('searches by email, taking wildcards literally', async () => {
    await withTestDb(async ({ adminDb }) => {
      await seed(adminDb)
      expect((await listUserActivity(adminDb, { search: 'BO_' })).total).toBe(1)
      expect((await listUserActivity(adminDb, { search: '%' })).total).toBe(0)
    })
  })
})
