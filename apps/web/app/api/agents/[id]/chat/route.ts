import { type Message } from '@vibesboard/contracts'
import { NextRequest, NextResponse } from 'next/server'

import { requireAuth } from '@/lib/auth/route-handler'
import { getAgentById, getAgentNamesByTenant } from '@vibesboard/agents/server'
import { canEditAgent } from '@vibesboard/agents/permissions'
import { agentChatRequestSchema } from '@vibesboard/agents/schema'
import {
  ensureConversation,
  updateConversationMessages,
  getConversation,
  recordConversationHandoff
} from '@vibesboard/agents/conversations'
import {
  MAX_CHAT_MESSAGE_LENGTH,
  buildChatHistory,
  isAutomaticMessage,
  recentMessages
} from '@vibesboard/agents/chat-history'
import { maybeAutoSummarize } from '@vibesboard/agents/auto-summarize'
import { runAgentStream } from '@vibesboard/ai/runtime'
import { nanoid } from '@vibesboard/utils'
import {
  detectCompletionMarker,
  extractHandoffTarget,
  stripCompletionMarkers,
  wrapStreamWithCompletionDetection
} from '@vibesboard/ai/completion'
import {
  dispatchAgentNotification,
  mapCompletionToEvent
} from '@vibesboard/agents/notifications'
import { validateHandoff, buildHandoffContext } from '@vibesboard/ai/handoff'
import { checkUsageLimit, recordUsage, usageLimitResponse } from '@/lib/usage'
import {
  incrementAgentResponseCount,
  reserveAgentResponseSlot
} from '@vibesboard/agents/limits'
import { OPENAI_CHAT_MODEL } from '@vibesboard/adapter-openai'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  let openConversationId: string | undefined
  try {
    const { id } = await params
    const authResult = await requireAuth()
    if (!authResult.ok) return authResult.response

    const user = authResult.user

    // Look up agent across all tenants by ID
    const agent = await getAgentById(id)

    if (!agent) {
      return new NextResponse('Agent not found', { status: 404 })
    }

    // This is the authenticated, private-agent endpoint. getAgentById resolves
    // an agent before the caller's tenant context exists so public routes can
    // use it too; never let that convenience turn a known agent UUID into
    // cross-tenant chat, RAG, or action access.
    const canEdit = await canEditAgent({
      sessionUserId: user.id,
      agentOwnerId: agent.userId,
      tenantId: agent.tenantId
    })
    if (!canEdit) {
      return new NextResponse('Forbidden', { status: 403 })
    }

    // Check tenant usage limit
    const usageCheck = await checkUsageLimit(agent.tenantId!)
    if (!usageCheck.allowed) {
      return usageLimitResponse(usageCheck)
    }

    const body = await req.json()
    const payload = agentChatRequestSchema.parse(body)
    const incomingMessages = payload.messages.map(message => ({
      ...message,
      id: message.id ?? nanoid()
    })) as Message[]
    if (
      (incomingMessages.at(-1)?.content.length ?? 0) > MAX_CHAT_MESSAGE_LENGTH
    ) {
      return NextResponse.json(
        {
          error: 'message_too_long',
          message: `That message is too long. Please keep it under ${MAX_CHAT_MESSAGE_LENGTH.toLocaleString('en')} characters.`
        },
        { status: 400 }
      )
    }

    const conversation = await ensureConversation({
      tenantId: agent.tenantId!,
      agentId: agent.id,
      conversationId: payload.conversationId,
      userId: user.id,
      initialMessages: incomingMessages.filter(m => !isAutomaticMessage(m))
    })
    openConversationId = conversation.id

    const isFirstTurn = !payload.conversationId
    const history = isFirstTurn
      ? incomingMessages
      : buildChatHistory({
          stored: conversation.messages ?? [],
          incoming: incomingMessages,
          regenerate: payload.regenerate
        })
    const savedHistory = history.filter(m => !isAutomaticMessage(m))
    const normalizedMessages = recentMessages(history)

    // Determine which agent actually handles this request
    let activeAgent = agent
    let handoffContext: string | undefined
    let handoffTargetNames: Record<string, string> = {}

    // If client requested handoff to another agent
    if (payload.handoffAgentId) {
      const existingConv = await getConversation(
        agent.tenantId!,
        agent.id,
        conversation.id
      )
      const chain = existingConv?.handoffChain ?? []
      const lastEntry = chain[chain.length - 1]
      const isContinuation = lastEntry?.toAgentId === payload.handoffAgentId

      if (isContinuation) {
        // This is a continuation — the handoff was already recorded.
        // Just load the target agent and route to it.
        const targetAgent = await getAgentById(payload.handoffAgentId)
        if (!targetAgent) {
          return NextResponse.json(
            { error: 'Target agent not found' },
            { status: 404 }
          )
        }
        // Prevent cross-tenant handoff continuations — target must be in the same workspace
        if (targetAgent.tenantId !== agent.tenantId) {
          return NextResponse.json(
            { error: 'Target agent is in a different workspace' },
            { status: 403 }
          )
        }
        activeAgent = targetAgent
        handoffContext = buildHandoffContext({
          sourceAgentName: agent.name,
          messages: normalizedMessages,
          summary: existingConv?.summary
        })
      } else {
        // New handoff — validate and record
        const validation = await validateHandoff({
          sourceAgent: agent,
          targetAgentId: payload.handoffAgentId,
          handoffChain: chain
        })

        if (!validation.valid || !validation.targetAgent) {
          return NextResponse.json(
            { error: validation.error ?? 'Handoff not allowed' },
            { status: 400 }
          )
        }

        activeAgent = validation.targetAgent
        handoffContext = buildHandoffContext({
          sourceAgentName: agent.name,
          messages: normalizedMessages,
          summary: existingConv?.summary
        })

        await recordConversationHandoff(
          agent.tenantId!,
          agent.id,
          conversation.id,
          {
            fromAgentId: agent.id,
            fromAgentName: agent.name,
            toAgentId: activeAgent.id,
            toAgentName: activeAgent.name
          }
        )
      }
    }

    // Use per-agent response counts from the conversation document
    const agentResponseCount =
      conversation.responseCounts?.[activeAgent.id] ?? 0
    if (
      activeAgent.maxResponses &&
      agentResponseCount >= activeAgent.maxResponses
    ) {
      return NextResponse.json(
        {
          error: 'conversation_limit_reached',
          message:
            'This chat has reached its limit. Reload the page to start a new one.'
        },
        { status: 403 }
      )
    }

    // Atomically reserve a response slot for the agent that will actually handle
    // this request. This covers both the non-handoff case (activeAgent === agent)
    // and the handoff case, and prevents concurrent requests from racing past
    // the limit check.
    if (activeAgent.maxAgentResponses) {
      const slotReserved = await reserveAgentResponseSlot(
        activeAgent.tenantId!,
        activeAgent.id,
        activeAgent.maxAgentResponses
      )
      if (!slotReserved) {
        return NextResponse.json(
          {
            error: 'Agent response limit reached',
            code: 'AGENT_LIMIT_REACHED'
          },
          { status: 403 }
        )
      }
    }

    // Resolve handoff target names for the active agent's system prompt.
    // Handoff targets are always in the same tenant, so use the batched
    // tenant-scoped lookup (a single query) instead of N per-agent lookups.
    if (activeAgent.handoffTargets?.length) {
      handoffTargetNames = await getAgentNamesByTenant(
        activeAgent.tenantId!,
        activeAgent.handoffTargets
      )
    }

    // Build messages for the agent — inject handoff context if this is a continuation
    const agentMessages = handoffContext
      ? [
          { id: nanoid(), role: 'system' as const, content: handoffContext },
          ...normalizedMessages
        ]
      : normalizedMessages

    // Calculate remaining responses using the active agent's config
    const remainingResponses = activeAgent.maxResponses
      ? activeAgent.maxResponses - agentResponseCount
      : null

    // Save the visitor's message before asking the model, so it survives even
    // if the model never answers.
    if (!isFirstTurn) {
      await updateConversationMessages({
        tenantId: agent.tenantId!,
        agentId: agent.id,
        conversationId: conversation.id,
        messages: savedHistory
      })
    }

    const stream = await runAgentStream({
      agent: activeAgent,
      messages: agentMessages,
      handoffTargetNames,
      remainingResponses,
      onCompletion: async (completion, usage) => {
        const reason = detectCompletionMarker(completion)
        const cleanedCompletion = stripCompletionMarkers(completion)
        const nextMessages = [
          ...savedHistory,
          {
            id: nanoid(),
            role: 'assistant' as const,
            content: cleanedCompletion
          }
        ]
        await updateConversationMessages({
          tenantId: agent.tenantId!,
          agentId: agent.id,
          conversationId: conversation.id,
          messages: nextMessages,
          respondingAgentId: activeAgent.id
        })

        maybeAutoSummarize({
          tenantId: agent.tenantId!,
          agentId: agent.id,
          conversationId: conversation.id,
          messages: nextMessages,
          currentSummary: conversation.summary,
          summaryResponseCount: conversation.summaryResponseCount,
          responseCounts: conversation.responseCounts
        }).catch(err => console.error('[chat] Auto-summarize failed:', err))

        // Record agent-to-agent handoff if detected in stream (validate first)
        if (reason === 'handoff_to_agent') {
          const targetId = extractHandoffTarget(completion)
          if (targetId) {
            const existingConvForHandoff = await getConversation(
              agent.tenantId!,
              agent.id,
              conversation.id
            )
            const validation = await validateHandoff({
              sourceAgent: activeAgent,
              targetAgentId: targetId,
              handoffChain: existingConvForHandoff?.handoffChain ?? []
            })
            if (validation.valid && validation.targetAgent) {
              await recordConversationHandoff(
                agent.tenantId!,
                agent.id,
                conversation.id,
                {
                  fromAgentId: activeAgent.id,
                  fromAgentName: activeAgent.name,
                  toAgentId: validation.targetAgent.id,
                  toAgentName: validation.targetAgent.name
                }
              )
            }
          }
        }

        // Capped agents (maxAgentResponses set) had their slot reserved atomically
        // before the stream started — do not double-count here.
        // Uncapped agents increment here; await so the write completes before the
        // function context is reclaimed by the serverless runtime.
        if (!activeAgent.maxAgentResponses) {
          await incrementAgentResponseCount(
            activeAgent.tenantId!,
            activeAgent.id
          ).catch((e: unknown) =>
            console.error('[chat] Failed to increment response count:', e)
          )
        }

        // Record usage for metering (fire-and-forget)
        await recordUsage({
          tenantId: agent.tenantId!,
          agentId: activeAgent.id,
          conversationId: conversation.id,
          userId: user.id,
          source: 'chat',
          model: OPENAI_CHAT_MODEL,
          inputTokens: usage?.promptTokens,
          outputTokens: usage?.completionTokens
        })

        // Response counts for handoff target agents are maintained by
        // updateConversationMessages(respondingAgentId); derived handoff refs
        // read them directly, so no separate ref update is needed.

        const event = mapCompletionToEvent(reason)
        if (event) {
          await dispatchAgentNotification({
            agent: activeAgent,
            conversationId: conversation.id,
            event,
            messageCount: agentResponseCount
          })
        }
      }
    })

    const transformedStream = wrapStreamWithCompletionDetection(
      stream,
      activeAgent.maxResponses,
      agentResponseCount,
      handoffTargetNames,
      activeAgent.quickSuggestionsMode === 'always' ||
        activeAgent.quickSuggestionsMode === 'smart'
        ? (activeAgent.quickSuggestionsCount ?? 4)
        : 0
    )

    const currentRemainingResponses = activeAgent.maxResponses
      ? activeAgent.maxResponses - agentResponseCount - 1
      : null

    return new Response(transformedStream, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Content-Encoding': 'identity',
        'X-Accel-Buffering': 'no',
        'x-conversation-id': conversation.id,
        'x-agent-mode': activeAgent.mode,
        'x-max-responses': String(activeAgent.maxResponses ?? ''),
        'x-max-agent-responses': String(activeAgent.maxAgentResponses ?? ''),
        'x-total-response-count': String(
          (activeAgent.totalResponseCount ?? 0) + 1
        ),
        'x-agent-id': activeAgent.id,
        'x-agent-name': activeAgent.name,
        'x-remaining-responses': String(currentRemainingResponses ?? '')
      }
    })
  } catch (err) {
    console.error('[agent-chat] handler failed:', err)
    if (err instanceof Error && err.name === 'ZodError') {
      return NextResponse.json(
        {
          error: 'invalid_request',
          message:
            'That message could not be sent. Please reload and try again.'
        },
        { status: 400 }
      )
    }
    return NextResponse.json(
      { error: 'Chat request failed. Please try again.' },
      {
        status: 500,
        // Lets "Try again" continue this conversation instead of opening another.
        headers: openConversationId
          ? { 'x-conversation-id': openConversationId }
          : undefined
      }
    )
  }
}
