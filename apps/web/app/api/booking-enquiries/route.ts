import { NextResponse } from 'next/server'
import { requireWorkspace } from '@/lib/auth/workspace'
import { getAgentForMember } from '@vibesboard/agents/server'
import {
  listEnquiriesForAgent,
  listEnquiriesForTenant
} from '@vibesboard/booking-enquiries'

export const runtime = 'nodejs'

/** List the 100 most recent enquiries for a workspace or one of its agents. */
export async function GET(req: Request) {
  const access = await requireWorkspace(req)
  if (!access.ok) return access.response
  const tenantId = access.workspace.id
  const params = new URL(req.url).searchParams
  const agentId = params.get('agentId')
  if (agentId === null && params.has('tenant_id')) {
    const enquiries = await listEnquiriesForTenant(tenantId, 100)
    return NextResponse.json({ enquiries })
  }
  if (!agentId)
    return NextResponse.json({ error: 'agentId is required' }, { status: 400 })

  const agent = await getAgentForMember(tenantId, agentId)
  if (!agent)
    return NextResponse.json({ error: 'Agent not found' }, { status: 404 })

  const enquiries = await listEnquiriesForAgent(tenantId, agentId, 100)
  return NextResponse.json({ enquiries })
}
