import 'server-only'

import { type NotificationEvent } from '@vibesboard/contracts'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import type { VibeAgent } from '@vibesboard/contracts'
import type { CompletionReason } from '@vibesboard/ai/completion'
import { createInAppNotification, getUserEmail } from './notifications-db.ts'
import { DEFAULT_NOTIFICATION_CONFIG } from './notification-defaults.ts'
import { signPayload } from './webhook-utils.ts'
import { safeFetch } from '@vibesboard/utils/safe-fetch'

// ─── Public API ──────────────────────────────────────────────────────

interface NotificationPayload {
  agent: VibeAgent
  conversationId: string
  event: NotificationEvent
  summary?: string | null
  messageCount?: number
}

/**
 * Map a CompletionReason to a NotificationEvent.
 * Returns null for unknown/unhandled reasons.
 */
export function mapCompletionToEvent(
  reason: CompletionReason
): NotificationEvent | null {
  switch (reason) {
    case 'collection_complete':
    case 'info_complete':
    case 'max_responses':
    case 'max_messages':
      return 'completed'
    case 'handoff_to_human':
      return 'handoff'
    case 'handoff_to_agent':
      return 'agent_handoff'
    default:
      return null
  }
}

/**
 * Waits for the in-app, push, email and webhook deliveries it starts.
 * Checks feature flags + agent config, then dispatches to enabled channels.
 * Never throws — all errors are logged and swallowed.
 */
export async function dispatchAgentNotification(
  payload: NotificationPayload
): Promise<void> {
  try {
    await _dispatchAsync(payload)
  } catch {
    // Database errors may include SQL parameters such as private summaries.
    console.error('[notifications] Dispatch failed')
  }
}

// ─── Internal dispatch ───────────────────────────────────────────────

async function _dispatchAsync(payload: NotificationPayload): Promise<void> {
  const { agent, event } = payload
  const tenantId = agent.tenantId
  if (!tenantId) return

  // 1. Master feature flag gate
  const masterEnabled = await isFeatureEnabled(tenantId, 'AGENT_NOTIFICATIONS')
  if (!masterEnabled) return

  // 2. Per-agent config gate
  const config = agent.notificationConfig ?? DEFAULT_NOTIFICATION_CONFIG
  if (!config.enabled) return
  if (!config.events.includes(event)) return

  const external: Promise<void>[] = []

  // 3. Check sub-flags and agent channel config, dispatch enabled channels

  if (config.inApp?.enabled) {
    const flagEnabled = await isFeatureEnabled(
      tenantId,
      'AGENT_NOTIFICATIONS_INAPP'
    )
    if (flagEnabled) {
      await sendInAppNotification(payload).catch(() => {
        console.error(
          '[notifications] Could not persist activity and mobile deliveries'
        )
      })
    }
  }

  if (config.email?.enabled) {
    const flagEnabled = await isFeatureEnabled(
      tenantId,
      'AGENT_NOTIFICATIONS_EMAIL'
    )
    if (flagEnabled) {
      external.push(
        sendEmailNotification(payload, config.email.address).catch(() => {
          console.error('[notifications] Email dispatch failed')
        })
      )
    }
  }

  if (config.webhook?.enabled && config.webhook.url) {
    const flagEnabled = await isFeatureEnabled(
      tenantId,
      'AGENT_NOTIFICATIONS_WEBHOOK'
    )
    if (flagEnabled) {
      external.push(
        sendWebhookNotification(
          payload,
          config.webhook.url,
          config.webhook.secret
        ).catch(() => {
          console.error('[notifications] Webhook dispatch failed')
        })
      )
    }
  }

  // Work left running after the response ends can be cut off by the host.
  await Promise.all(external)
}

// ─── Senders ─────────────────────────────────────────────────────────

async function sendInAppNotification(
  payload: NotificationPayload
): Promise<void> {
  const { agent, conversationId, event, summary } = payload
  await createInAppNotification({
    tenantId: agent.tenantId!,
    agentId: agent.id,
    conversationId: conversationId || null,
    event,
    summary: summary ?? null
  })
}

async function sendEmailNotification(
  payload: NotificationPayload,
  configuredAddress?: string | null
): Promise<void> {
  const { agent, conversationId, event, summary } = payload

  let toAddress = configuredAddress
  if (!toAddress) {
    toAddress = await getUserEmail(agent.userId)
  }
  if (!toAddress) return

  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    console.warn(
      '[notifications] RESEND_API_KEY not configured, skipping email'
    )
    return
  }

  const { Resend } = await import('resend')
  const resend = new Resend(apiKey)

  const eventLabel =
    event === 'handoff'
      ? 'needs human handoff'
      : event === 'agent_handoff'
        ? 'transferred to another agent'
        : 'completed'
  const subject = `[${agent.name}] Conversation ${eventLabel}`

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
  const conversationUrl = `${appUrl}/agents/${agent.id}/conversations/${conversationId}`

  const lines = [
    `Agent: ${agent.name}`,
    `Event: ${eventLabel}`,
    summary ? `\nSummary:\n${summary}` : null,
    `\nView conversation:\n${conversationUrl}`
  ]
    .filter(Boolean)
    .join('\n')

  // Resend reports a refusal in the result instead of throwing.
  const { error } = await resend.emails.send({
    // Neutral placeholder: forks must set NOTIFICATION_EMAIL_FROM to their own
    // verified domain — never inherit a first-party sender.
    from:
      process.env.NOTIFICATION_EMAIL_FROM || 'Vibesboard <noreply@example.com>',
    to: toAddress,
    subject,
    text: lines
  })
  if (error) {
    console.error('[notifications] Email was refused:', error.name)
  }
}

async function sendWebhookNotification(
  payload: NotificationPayload,
  url: string,
  secret?: string | null
): Promise<void> {
  const body = JSON.stringify({
    event: payload.event,
    agentId: payload.agent.id,
    agentName: payload.agent.name,
    conversationId: payload.conversationId,
    summary: payload.summary ?? null,
    messageCount: payload.messageCount ?? null,
    timestamp: new Date().toISOString()
  })

  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  }

  if (secret) {
    headers['X-Notification-Signature'] = signPayload(body, secret)
  }

  // safeFetch DNS-resolves the target and rejects private/redirect-to-private
  // destinations, replacing the literal-only assertSafeCallbackUrl pre-check.
  const res = await safeFetch(
    url,
    { method: 'POST', headers, body },
    { timeoutMs: 10_000 }
  )

  if (!res.ok) {
    console.warn(`[notifications] Webhook delivery failed: ${res.status}`)
  }
}
