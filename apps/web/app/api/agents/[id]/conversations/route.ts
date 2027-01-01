import { NextRequest, NextResponse } from 'next/server'

import { requireAuth } from '@/lib/auth/route-handler'
import { getAgentById } from '@vibesboard/agents/server'
import { canEditAgent } from '@vibesboard/agents/permissions'
import { responsesCsv } from '@vibesboard/agents/collector-response'
import {
  visitorPage,
  exportVisitorAnswers,
  listAgentConversations
} from '@vibesboard/agents/conversations'

export const runtime = 'nodejs'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const authResult = await requireAuth()
  if (!authResult.ok) return authResult.response

  const agent = await getAgentById(id)

  if (!agent) {
    return new NextResponse('Not found', { status: 404 })
  }

  // getAgentById is scoped by agent id only and reads through the BYPASSRLS
  // migrate role, so authentication alone would let any signed-in user read
  // another tenant's visitor transcripts.
  const canEdit = await canEditAgent({
    sessionUserId: authResult.user.id,
    agentOwnerId: agent.userId,
    tenantId: agent.tenantId
  })
  if (!canEdit) {
    return new NextResponse('Forbidden', { status: 403 })
  }

  const paramsIn = _req.nextUrl.searchParams
  const view = paramsIn.get('view')
  if (view === 'responses' || view === 'visitors' || view === 'csv') {
    const query = paramsIn.get('q') ?? ''
    if (view === 'csv') {
      return exportCsv(agent, id, query)
    }
    return pagedVisitors(agent.tenantId, id, query, view, paramsIn.get('page'))
  }
  const conversations = await listAgentConversations(agent.tenantId, agent.id)
  return NextResponse.json({ conversations })
}

async function exportCsv(
  agent: NonNullable<Awaited<ReturnType<typeof getAgentById>>>,
  id: string,
  query: string
) {
  const rows = await exportVisitorAnswers(agent.tenantId, id, {
    query
  })
  const fields = [
    ...new Set([
      ...(agent.collectionFields ?? [])
        .slice()
        .sort((a, b) => a.order - b.order)
        .map(f => f.label),
      ...rows.flatMap(r => Object.keys(r.answers ?? {}))
    ])
  ]
  const csv = responsesCsv(
    ['Conversation ID', 'Updated (UTC)', ...fields],
    rows.map(r => [
      r.id,
      r.updatedAt.toISOString(),
      ...fields.map(k => r.answers?.[k] ?? '')
    ])
  )
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv;charset=utf-8',
      'Content-Disposition': 'attachment; filename="responses.csv"',
      'Cache-Control': 'private, no-store'
    }
  })
}

async function pagedVisitors(
  tenantId: string,
  agentId: string,
  query: string,
  view: 'visitors' | 'responses',
  pageParam: string | null
) {
  const page = Number(pageParam ?? 0)
  if (!Number.isSafeInteger(page) || page < 0 || page > 10000000) {
    return new NextResponse('Invalid page', { status: 400 })
  }
  const limit = view === 'visitors' ? 5 : 10
  const result = await visitorPage(tenantId, agentId, {
    query,
    limit,
    offset: page * limit
  })
  return NextResponse.json(result, {
    headers: { 'Cache-Control': 'private, no-store' }
  })
}
