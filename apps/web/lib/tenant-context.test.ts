import { randomUUID } from 'node:crypto'
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest'
import { inArray } from 'drizzle-orm'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import {
  tenantMembers,
  tenants,
  users
} from '@vibesboard/adapter-postgres/schema'

const cookie = { value: '' }
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => (cookie.value ? { value: cookie.value } : undefined)
  })
}))

const { getActiveTenant } = await import('./tenant-context')

const [member, owner, own, shared, foreign] = Array.from({ length: 5 }, () =>
  randomUUID()
)

beforeAll(async () => {
  const db = getMigrateDb()
  await db
    .insert(users)
    .values(
      [member, owner].map(id => ({ id, email: `${id}@test.dev`, name: 'T' }))
    )
  await db.insert(tenants).values(
    [own, shared, foreign].map(id => ({
      id,
      name: 'W',
      slug: `w-${id}`,
      createdBy: owner,
      isPersonal: id === own
    }))
  )
  await db.insert(tenantMembers).values([
    { tenantId: own, userId: member, role: 'TENANT_ADMIN' },
    { tenantId: shared, userId: member, role: 'MEMBER' },
    { tenantId: foreign, userId: owner, role: 'TENANT_ADMIN' }
  ] as (typeof tenantMembers.$inferInsert)[])
})
afterAll(async () => {
  const db = getMigrateDb()
  await db.delete(tenants).where(inArray(tenants.id, [own, shared, foreign]))
  await db.delete(users).where(inArray(users.id, [member, owner]))
})
beforeEach(() => {
  cookie.value = ''
})

describe('getActiveTenant', () => {
  it('uses the workspace in the cookie when the user belongs to it', async () => {
    cookie.value = shared
    expect(await getActiveTenant(member)).toBe(shared)
  })

  it('falls back to their own workspace when they are not a member', async () => {
    cookie.value = foreign
    expect(await getActiveTenant(member)).toBe(own)
  })
})
