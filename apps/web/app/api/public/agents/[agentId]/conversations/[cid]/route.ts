import { NextRequest, NextResponse } from 'next/server'

import { getAgentById } from '@vibesboard/agents/server'
import {
  ensureExternalSessionId,
  getExternalSessionId
} from '@/lib/agent-cookies'
import {
  getConversation,
  closeConversation
} from '@vibesboard/agents/conversations'

export const runtime = 'nodejs'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ agentId: string; cid: string }> }
) {
  const { agentId, cid } = await params
  const agent = await getAgentById(agentId)

  if (!agent) {
    return new NextResponse('Agent not found', { status: 404 })
  }

  const tenantId = agent.tenantId!
  const externalId = await ensureExternalSessionId(agentId)
  const conversation = await getConversation(tenantId, agent.id, cid)

  if (!conversation || conversation.agentId !== agent.id) {
    return new NextResponse('Not found', { status: 404 })
  }

  if (conversation.externalId !== externalId) {
    return new NextResponse('Unauthorized', { status: 401 })
  }

  return NextResponse.json({ conversation })
}

// End the visitor's own session without treating a partial form as submitted.
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ agentId: string; cid: string }> }
) {
  const { agentId, cid } = await params
  const visitor = await getExternalSessionId(agentId)
  if (!visitor) return new NextResponse('Unauthorized', { status: 401 })
  if ((await req.json().catch(() => null))?.action !== 'close')
    return new NextResponse('Invalid request', { status: 400 })
  const agent = await getAgentById(agentId)
  if (!agent?.tenantId) return new NextResponse('Not found', { status: 404 })
  const conversation = await getConversation(agent.tenantId, agentId, cid)
  if (!conversation || conversation.externalId !== visitor)
    return new NextResponse('Not found', { status: 404 })
  if (!conversation.closedAt)
    await closeConversation(agent.tenantId, agentId, cid, null)
  return new NextResponse(null, { status: 204 })
}
