import {
  handoffOffset,
  PAGE_SIZE
} from '@/components/agents/agent-handoff-filter'
import { and, eq, ne, sql, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { requireAuth } from '@/lib/auth/route-handler'
import { canEditAgent } from '@vibesboard/agents/permissions'
import { getAgentById } from '@vibesboard/agents/server'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import { agents as a } from '@vibesboard/adapter-postgres/schema'

const schema = z.object({
  query: z.string(),
  mode: z.enum(['all', 'provider', 'collector']),
  page: z.number().int().min(0).max(10000000),
  selected: z.array(z.string().uuid()).optional()
})

// POST keeps potentially long selected ID lists out of the URL.
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response
  const { id } = await params
  const agent = await getAgentById(id)
  if (
    !agent?.tenantId ||
    !(await canEditAgent({
      sessionUserId: auth.user.id,
      tenantId: agent.tenantId,
      agentOwnerId: agent.userId
    }))
  )
    return new Response(null, { status: 403 })
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return new Response(null, { status: 400 })
  const { query, mode, page, selected } = parsed.data
  const db = getMigrateDb()
  const where = and(
    eq(a.tenantId, agent.tenantId),
    ne(a.id, id),
    mode === 'all' ? undefined : eq(a.mode, mode),
    query.trim()
      ? sql`strpos(lower(${a.name}),lower(${query.trim()}))>0`
      : undefined,
    selected ? inArray(a.id, selected) : undefined
  )
  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(a)
    .where(where)
  const offset = handoffOffset(page, total)
  const items = await db
    .select({ id: a.id, name: a.name, mode: a.mode })
    .from(a)
    .where(where)
    .orderBy(a.name, a.id)
    .limit(PAGE_SIZE)
    .offset(offset)
  return Response.json({ items, total, offset })
}
