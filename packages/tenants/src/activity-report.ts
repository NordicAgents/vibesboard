import { sql, type SQL } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '@vibesboard/adapter-postgres/schema'

/**
 * Operator reports over activity_events. Callers must pass the migrate-role
 * connection and must have checked that the viewer is a super admin.
 */
type Db = PostgresJsDatabase<typeof schema>

async function rows<T>(db: Db, query: SQL): Promise<T[]> {
  return (await db.execute(query)) as unknown as T[]
}

const toIso = (value: string | Date | null) =>
  value === null ? null : new Date(value).toISOString()

export interface ActivitySummary {
  activeUsers: { day: number; week: number; month: number }
  /** People who signed up in the last 30 days, and how far they got. */
  funnel: {
    signedUp: number
    createdAgent: number
    tested: number
    reachedVisitor: number
  }
  actions: { action: string; count: number; users: number }[]
  pages: { path: string; views: number; users: number }[]
}

export async function getActivitySummary(db: Db): Promise<ActivitySummary> {
  const [active, funnel, actions, pages] = await Promise.all([
    rows<ActivitySummary['activeUsers']>(
      db,
      sql`
        select
          count(distinct user_id) filter (
            where created_at > now() - interval '1 day')::int as day,
          count(distinct user_id) filter (
            where created_at > now() - interval '7 days')::int as week,
          count(distinct user_id)::int as month
        from activity_events
        where created_at > now() - interval '30 days'`
    ),
    // Computed from the app's own tables, so it also covers the time before
    // tracking was switched on.
    rows<ActivitySummary['funnel']>(
      db,
      sql`
        with steps as (
          select
            exists (select 1 from agents a where a.user_id = u.id) as created,
            exists (
              select 1 from conversations v join agents a on a.id = v.agent_id
              where a.user_id = u.id and v.user_id = u.id
            ) as tested,
            exists (
              select 1 from conversations v join agents a on a.id = v.agent_id
              where a.user_id = u.id and v.external_id is not null
            ) as reached
          from users u
          where u.created_at > now() - interval '30 days'
        )
        select
          count(*)::int as "signedUp",
          count(*) filter (where created)::int as "createdAgent",
          count(*) filter (where tested)::int as "tested",
          count(*) filter (where reached)::int as "reachedVisitor"
        from steps`
    ),
    rows<ActivitySummary['actions'][number]>(
      db,
      sql`
        select action, count(*)::int as count,
               count(distinct user_id)::int as users
        from activity_events
        where created_at > now() - interval '30 days'
          and action <> 'page.viewed'
        group by action
        order by count desc, action`
    ),
    rows<ActivitySummary['pages'][number]>(
      db,
      sql`
        select detail as path, count(*)::int as views,
               count(distinct user_id)::int as users
        from activity_events
        where created_at > now() - interval '30 days'
          and action = 'page.viewed'
        group by detail
        order by views desc, detail
        limit 20`
    )
  ])

  return { activeUsers: active[0], funnel: funnel[0], actions, pages }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface ActivityRow {
  id: string
  action: string
  detail: string | null
  createdAt: string
  userId: string
  email: string
  workspace: string | null
}

export async function listActivity(
  db: Db,
  {
    userId,
    action,
    page = 1,
    limit = 50
  }: { userId?: string; action?: string; page?: number; limit?: number }
): Promise<{ events: ActivityRow[]; total: number }> {
  // A hand-edited URL must not become a database error.
  if (userId && !UUID.test(userId)) return { events: [], total: 0 }

  const where = sql`
    where true
    ${userId ? sql`and e.user_id = ${userId}` : sql``}
    ${action ? sql`and e.action = ${action}` : sql``}`

  const [events, count] = await Promise.all([
    rows<ActivityRow>(
      db,
      sql`
        select e.id, e.action, e.detail, e.created_at as "createdAt",
               e.user_id as "userId", u.email, t.name as workspace
        from activity_events e
        join users u on u.id = e.user_id
        left join tenants t on t.id = e.tenant_id
        ${where}
        order by e.created_at desc, e.id desc
        limit ${limit} offset ${(Math.max(1, page) - 1) * limit}`
    ),
    rows<{ total: number }>(
      db,
      sql`select count(*)::int as total from activity_events e ${where}`
    )
  ])

  return {
    events: events.map(e => ({ ...e, createdAt: toIso(e.createdAt)! })),
    total: count[0].total
  }
}

export interface UserActivityRow {
  id: string
  email: string
  signedUp: string
  lastSeen: string | null
  agents: number
  actions30d: number
}

export async function listUserActivity(
  db: Db,
  {
    search,
    page = 1,
    limit = 25
  }: { search?: string; page?: number; limit?: number }
): Promise<{ users: UserActivityRow[]; total: number }> {
  const where = search
    ? sql`where u.email ilike ${`%${search.replace(/[\\%_]/g, '\\$&')}%`}`
    : sql``

  const [users, count] = await Promise.all([
    rows<UserActivityRow>(
      db,
      sql`
        select u.id, u.email, u.created_at as "signedUp",
               a.last_seen as "lastSeen",
               coalesce(a.actions, 0)::int as "actions30d",
               (select count(*) from agents g where g.user_id = u.id)::int
                 as agents
        from users u
        left join (
          select user_id, max(created_at) as last_seen,
                 count(*) filter (
                   where created_at > now() - interval '30 days') as actions
          from activity_events
          group by user_id
        ) a on a.user_id = u.id
        ${where}
        order by a.last_seen desc nulls last, u.created_at desc
        limit ${limit} offset ${(Math.max(1, page) - 1) * limit}`
    ),
    rows<{ total: number }>(
      db,
      sql`select count(*)::int as total from users u ${where}`
    )
  ])

  return {
    users: users.map(u => ({
      ...u,
      signedUp: toIso(u.signedUp)!,
      lastSeen: toIso(u.lastSeen)
    })),
    total: count[0].total
  }
}
