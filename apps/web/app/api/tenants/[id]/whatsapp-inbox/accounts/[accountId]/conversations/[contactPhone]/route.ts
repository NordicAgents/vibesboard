import { NextRequest, NextResponse } from 'next/server'
import { requireTenantMember } from '@/lib/auth/route-handler'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import {
  getConversation,
  updateConversationStatus,
  assignConversation,
  markAsRead,
  updateConversationAgentSettings
} from '@vibesboard/channel-whatsapp/conversations'
import { getInboxAccount } from '@vibesboard/channel-whatsapp/accounts'
import { patchInboxConversation } from '@/lib/patch-inbox-conversation'

export const runtime = 'nodejs'

/**
 * GET — Get a single conversation.
 */
type RouteParams = {
  params: Promise<{ id: string; accountId: string; contactPhone: string }>
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { id: tenantId, accountId, contactPhone } = await params
    const authResult = await requireTenantMember(tenantId)
    if (!authResult.ok) return authResult.response

    const hasAccess = await isFeatureEnabled(tenantId, 'WHATSAPP_INBOX')
    if (!hasAccess) {
      return NextResponse.json(
        { error: 'WhatsApp Inbox feature is not enabled' },
        { status: 403 }
      )
    }

    const conversation = await getConversation(
      tenantId,
      accountId,
      contactPhone
    )
    if (!conversation) {
      return NextResponse.json(
        { error: 'Conversation not found' },
        { status: 404 }
      )
    }

    return NextResponse.json(conversation)
  } catch (error: any) {
    console.error('Get conversation error:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to get conversation' },
      { status: 500 }
    )
  }
}

/**
 * PATCH — Update conversation (status, assignee, mark as read).
 * Body: { status?, assignedTo?, markAsRead? }
 */
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const { id: tenantId, accountId, contactPhone } = await params
    const authResult = await requireTenantMember(tenantId)
    if (!authResult.ok) return authResult.response

    const hasAccess = await isFeatureEnabled(tenantId, 'WHATSAPP_INBOX')
    if (!hasAccess) {
      return NextResponse.json(
        { error: 'WhatsApp Inbox feature is not enabled' },
        { status: 403 }
      )
    }

    return await patchInboxConversation(
      request,
      [tenantId, accountId, contactPhone],
      {
        getInboxAccount,
        getConversation,
        updateConversationStatus,
        assignConversation,
        markAsRead,
        updateConversationAgentSettings
      }
    )
  } catch (error: any) {
    console.error('Update conversation error:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to update conversation' },
      { status: 500 }
    )
  }
}
