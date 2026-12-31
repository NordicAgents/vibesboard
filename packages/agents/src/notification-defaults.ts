import type { AgentNotificationConfig } from '@vibesboard/contracts'

/**
 * What an agent does when its owner has never opened the notification settings.
 * In-app only: an agent that has been quiet so far does not start sending email.
 */
export const DEFAULT_NOTIFICATION_CONFIG: AgentNotificationConfig = {
  enabled: true,
  events: ['completed', 'handoff'],
  inApp: { enabled: true },
  email: { enabled: false },
  webhook: { enabled: false }
}

/** New agents also email their owner, so a lead is not missed. */
export const NEW_AGENT_NOTIFICATION_CONFIG: AgentNotificationConfig = {
  ...DEFAULT_NOTIFICATION_CONFIG,
  email: { enabled: true }
}
