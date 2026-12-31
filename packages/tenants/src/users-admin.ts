import { eq, sql, type SQL } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import * as schema from '@vibesboard/adapter-postgres/schema'

/**
 * Operator actions on accounts. Callers must pass the migrate-role connection
 * and must have checked that the actor is a super admin.
 */
type Db = PostgresJsDatabase<typeof schema>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface ManagedUser {
  id: string
  email: string
  name: string | null
  disabled: boolean
  isSuperAdmin: boolean
  emailVerified: boolean
  signedUp: string
  agents: number
  workspaces: number
  activeSessions: number
}

export async function listUsers(
  db: Db,
  {
    search,
    page = 1,
    limit = 25
  }: { search?: string; page?: number; limit?: number }
): Promise<{ users: ManagedUser[]; total: number }> {
  let where: SQL = sql``
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`
    where = sql`where u.email ilike ${like} or u.name ilike ${like}`
  }

  const [found, count] = await Promise.all([
    db.execute(sql`
      select u.id, u.email, u.name, u.disabled,
             u.is_super_admin as "isSuperAdmin",
             u.email_verified as "emailVerified",
             u.created_at as "signedUp",
             (select count(*) from agents a where a.user_id = u.id)::int
               as agents,
             (select count(*) from tenant_members m where m.user_id = u.id)::int
               as workspaces,
             (select count(*) from sessions s
               where s.user_id = u.id and s.expires_at > now())::int
               as "activeSessions"
      from users u
      ${where}
      order by u.created_at desc, u.id desc
      limit ${limit} offset ${(Math.max(1, page) - 1) * limit}`),
    db.execute(sql`select count(*)::int as total from users u ${where}`)
  ])

  return {
    users: (found as unknown as ManagedUser[]).map(u => ({
      ...u,
      signedUp: new Date(u.signedUp).toISOString()
    })),
    total: (count as unknown as { total: number }[])[0].total
  }
}

export type UserActionResult =
  | { ok: true }
  | { ok: false; code: 'NOT_FOUND' | 'SELF' | 'SUPER_ADMIN' }

/** End every session, including a phone sign-in that is approved but unused. */
async function endSessions(db: Db, userId: string) {
  await db.delete(schema.sessions).where(eq(schema.sessions.userId, userId))
  await db
    .delete(schema.deviceCodes)
    .where(eq(schema.deviceCodes.userId, userId))
}

async function findTarget(db: Db, actorId: string, userId: string) {
  if (!UUID.test(userId)) return { ok: false, code: 'NOT_FOUND' } as const
  if (userId === actorId) return { ok: false, code: 'SELF' } as const
  const [user] = await db
    .select({ isSuperAdmin: schema.users.isSuperAdmin })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1)
  if (!user) return { ok: false, code: 'NOT_FOUND' } as const
  return { ok: true, user } as const
}

/**
 * Disable or re-enable an account. A disabled person is signed out and cannot
 * sign in again; their workspaces and agents are left exactly as they are.
 */
export async function setUserAccess(
  db: Db,
  {
    actorId,
    userId,
    disabled
  }: { actorId: string; userId: string; disabled: boolean }
): Promise<UserActionResult> {
  return db.transaction(async tx => {
    const scoped = tx as unknown as Db
    const target = await findTarget(scoped, actorId, userId)
    if (!target.ok) return target
    // One super admin must not be able to lock another out from a web page.
    if (disabled && target.user.isSuperAdmin) {
      return { ok: false, code: 'SUPER_ADMIN' }
    }
    await tx
      .update(schema.users)
      .set({ disabled, updatedAt: new Date() })
      .where(eq(schema.users.id, userId))
    if (disabled) await endSessions(scoped, userId)
    return { ok: true }
  })
}

export async function signOutUser(
  db: Db,
  { actorId, userId }: { actorId: string; userId: string }
): Promise<UserActionResult> {
  const target = await findTarget(db, actorId, userId)
  if (!target.ok) return target
  await endSessions(db, userId)
  return { ok: true }
}
