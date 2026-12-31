import { describe, expect, it } from 'vitest'
import { uuidv7 } from 'uuidv7'
import { eq } from 'drizzle-orm'
import { withTestDb } from '@vibesboard/adapter-postgres/test-utils'
import {
  deviceCodes,
  sessions,
  users
} from '@vibesboard/adapter-postgres/schema'
import { listUsers, setUserAccess, signOutUser } from '../users-admin.ts'

const later = () => new Date(Date.now() + 86_400_000)

async function seed(db: any) {
  const admin = uuidv7()
  const ana = uuidv7()
  const bo = uuidv7()
  await db.insert(users).values([
    { id: admin, email: 'boss@op.test', isSuperAdmin: true },
    { id: ana, email: 'ana@acme.test', name: 'Ana Berg' },
    { id: bo, email: 'bo_b@acme.test' }
  ])
  const session = (userId: string, expiresAt = later()) => ({
    id: uuidv7(),
    userId,
    token: uuidv7(),
    expiresAt
  })
  await db
    .insert(sessions)
    .values([
      session(ana),
      session(ana),
      session(ana, new Date(Date.now() - 1000)),
      session(bo)
    ])
  await db.insert(deviceCodes).values({
    id: uuidv7(),
    deviceCode: uuidv7(),
    userCode: uuidv7(),
    userId: ana,
    status: 'approved',
    expiresAt: later()
  })
  return { admin, ana, bo }
}

const sessionsOf = (db: any, userId: string) =>
  db.select().from(sessions).where(eq(sessions.userId, userId))

describe('listUsers', () => {
  it('lists people with how many places they are signed in', async () => {
    await withTestDb(async ({ adminDb }) => {
      const { ana } = await seed(adminDb)
      const res = await listUsers(adminDb, {})
      expect(res.total).toBe(3)
      expect(res.users.find(u => u.id === ana)).toMatchObject({
        email: 'ana@acme.test',
        name: 'Ana Berg',
        disabled: false,
        isSuperAdmin: false,
        activeSessions: 2,
        agents: 0,
        workspaces: 0
      })
    })
  })

  it('searches name and email, taking wildcards literally', async () => {
    await withTestDb(async ({ adminDb }) => {
      await seed(adminDb)
      expect((await listUsers(adminDb, { search: 'berg' })).total).toBe(1)
      expect((await listUsers(adminDb, { search: 'BO_' })).total).toBe(1)
      expect((await listUsers(adminDb, { search: '%' })).total).toBe(0)
    })
  })

  it('pages', async () => {
    await withTestDb(async ({ adminDb }) => {
      await seed(adminDb)
      const res = await listUsers(adminDb, { page: 2, limit: 2 })
      expect(res.total).toBe(3)
      expect(res.users).toHaveLength(1)
    })
  })
})

describe('setUserAccess', () => {
  it('disabling signs the person out everywhere, and can be undone', async () => {
    await withTestDb(async ({ adminDb }) => {
      const { admin, ana, bo } = await seed(adminDb)
      const off = await setUserAccess(adminDb, {
        actorId: admin,
        userId: ana,
        disabled: true
      })
      expect(off).toEqual({ ok: true })
      expect(await sessionsOf(adminDb, ana)).toHaveLength(0)
      expect(await sessionsOf(adminDb, bo)).toHaveLength(1)
      expect(await adminDb.select().from(deviceCodes)).toHaveLength(0)
      const [row] = await adminDb.select().from(users).where(eq(users.id, ana))
      expect(row.disabled).toBe(true)

      await setUserAccess(adminDb, {
        actorId: admin,
        userId: ana,
        disabled: false
      })
      const [again] = await adminDb
        .select()
        .from(users)
        .where(eq(users.id, ana))
      expect(again.disabled).toBe(false)
    })
  })

  it('protects yourself, other super admins and unknown ids', async () => {
    await withTestDb(async ({ adminDb }) => {
      const { admin, ana } = await seed(adminDb)
      const off = (actorId: string, userId: string) =>
        setUserAccess(adminDb, { actorId, userId, disabled: true })
      expect(await off(admin, admin)).toEqual({ ok: false, code: 'SELF' })
      expect(await off(ana, admin)).toEqual({ ok: false, code: 'SUPER_ADMIN' })
      expect(await off(admin, uuidv7())).toEqual({
        ok: false,
        code: 'NOT_FOUND'
      })
      expect(await off(admin, 'nonsense')).toEqual({
        ok: false,
        code: 'NOT_FOUND'
      })
    })
  })
})

describe('signOutUser', () => {
  it('ends their sessions and leaves the account usable', async () => {
    await withTestDb(async ({ adminDb }) => {
      const { admin, ana } = await seed(adminDb)
      expect(
        await signOutUser(adminDb, { actorId: admin, userId: ana })
      ).toEqual({ ok: true })
      expect(await sessionsOf(adminDb, ana)).toHaveLength(0)
      const [row] = await adminDb.select().from(users).where(eq(users.id, ana))
      expect(row.disabled).toBe(false)
    })
  })

  it('will not sign out the person doing it', async () => {
    await withTestDb(async ({ adminDb }) => {
      const { admin } = await seed(adminDb)
      expect(
        await signOutUser(adminDb, { actorId: admin, userId: admin })
      ).toEqual({ ok: false, code: 'SELF' })
    })
  })
})
