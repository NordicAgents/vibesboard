import { NextResponse } from 'next/server'
import { z } from 'zod'

import { resumeConversation } from '@vibesboard/agents/conversations'
import { getAgentForMember } from '@vibesboard/agents/server'
import type { InboxConversationStatus } from '@vibesboard/contracts'
import { isMemberOfTenant } from '@vibesboard/policy/permissions'
import { isUuid } from '@vibesboard/utils'

const update = z.object({
  assignedAgentId: z.string().refine(isUuid).nullable().optional(),
  assignedTo: z.string().refine(isUuid).nullable().optional(),
  agentPaused: z.boolean().optional(),
  agentHandedOff: z.boolean().optional(),
  markAsRead: z.boolean().optional(),
  status: z.enum(['open', 'resolved', 'snoozed']).optional()
})

type Target = [tenantId: string, accountId: string, contactId: string]
type Settings = Pick<
  z.infer<typeof update>,
  'assignedAgentId' | 'agentPaused' | 'agentHandedOff'
>
type Assignment = { assignedAgentId?: string | null }
interface Operations {
  getInboxAccount: (
    tenantId: string,
    accountId: string
  ) => Promise<Assignment | null>
  getConversation: (
    ...target: Target
  ) => Promise<(Assignment & { agentConversationId?: string | null }) | null>
  updateConversationAgentSettings: (
    ...args: [...Target, Settings]
  ) => Promise<void>
  updateConversationStatus: (
    ...args: [...Target, InboxConversationStatus]
  ) => Promise<void>
  assignConversation: (...args: [...Target, string | null]) => Promise<void>
  markAsRead: (...target: Target) => Promise<void>
}

// Release the core handoff first. If it fails the channel stays paused and the
// operator can retry. The account default must not become a permanent override.
async function releaseHandoff(
  target: Target,
  settings: Settings,
  ops: Operations
) {
  const [tenantId, accountId] = target
  const conversation = await ops.getConversation(...target)
  if (!conversation?.agentConversationId) return
  const override =
    settings.assignedAgentId === undefined
      ? conversation.assignedAgentId
      : settings.assignedAgentId
  const agentId =
    override ??
    (await ops.getInboxAccount(tenantId, accountId))?.assignedAgentId
  if (agentId) {
    await resumeConversation(
      tenantId,
      agentId,
      conversation.agentConversationId
    )
  }
}

/** Called by both inbox routes after tenant membership and feature checks. */
export async function patchInboxConversation(
  request: Request,
  target: Target,
  ops: Operations
) {
  const parsed = update.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid conversation update' },
      { status: 400 }
    )
  }
  const [tenantId] = target
  const { status, assignedTo, markAsRead, ...settings } = parsed.data
  if (
    settings.assignedAgentId &&
    !(await getAgentForMember(tenantId, settings.assignedAgentId))
  ) {
    return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
  }
  if (assignedTo && !(await isMemberOfTenant(assignedTo, tenantId))) {
    return NextResponse.json({ error: 'Member not found' }, { status: 404 })
  }

  if (settings.agentHandedOff === false)
    await releaseHandoff(target, settings, ops)
  if (Object.keys(settings).length)
    await ops.updateConversationAgentSettings(...target, settings)
  if (status) await ops.updateConversationStatus(...target, status)
  if (assignedTo !== undefined)
    await ops.assignConversation(...target, assignedTo)
  if (markAsRead) await ops.markAsRead(...target)

  return NextResponse.json({ success: true })
}
