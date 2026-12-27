import { lt } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { uuidv7 } from 'uuidv7'

import * as schema from './schema/index.ts'
import { activityEvents } from './schema/activity.ts'

/**
 * Activity tracking for operators of a shared platform. It records that someone
 * did something — never what they typed — and nothing at all when self-hosted.
 */
export const ACTIVITY_ACTIONS = [
  'user.signed_up',
  'user.signed_in',
  'page.viewed',
  'agent.created',
  'agent.updated',
  'agent.deleted',
  'channel.connected',
  'invitation.sent',
  'invitation.accepted',
  'branding.updated',
  'feature.enabled',
  'feature.disabled',
  'workspace.created'
] as const

export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number]

export interface ActivityEvent {
  action: ActivityAction
  userId: string
  tenantId?: string | null
  /** A screen path or a feature name. Never user-entered text. */
  detail?: string | null
}

const DEFAULT_RETENTION_DAYS = 180

export function activityRetentionDays(): number {
  const days = Number(process.env.ACTIVITY_RETENTION_DAYS)
  return Number.isInteger(days) && days > 0 ? days : DEFAULT_RETENTION_DAYS
}

/** Best effort: a failure here must never fail what the person was doing. */
export async function recordActivity(
  db: PostgresJsDatabase<typeof schema>,
  { action, userId, tenantId, detail }: ActivityEvent
): Promise<void> {
  if (process.env.VIBESBOARD_MULTI_TENANT !== 'true') return

  try {
    await db.insert(activityEvents).values({
      id: uuidv7(),
      action,
      userId,
      tenantId: tenantId ?? null,
      detail: detail ?? null
    })
    // Sign-ins are frequent enough to keep the table trimmed without a cron
    // job, and rare enough that the indexed delete costs nothing noticeable.
    if (action === 'user.signed_in') {
      const cutoff = new Date(Date.now() - activityRetentionDays() * 86_400_000)
      await db
        .delete(activityEvents)
        .where(lt(activityEvents.createdAt, cutoff))
    }
  } catch (error) {
    console.warn(`[activity] could not record ${action}`, error)
  }
}
