import {
  recordActivity,
  type ActivityEvent
} from '@vibesboard/adapter-postgres/activity'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import { isMultiTenant } from '@/lib/platform-mode'

/** Note what a signed-in person did. Best effort, shared platform only. */
export async function trackActivity(event: ActivityEvent): Promise<void> {
  if (!isMultiTenant()) return
  try {
    await recordActivity(getMigrateDb(), event)
  } catch (error) {
    console.warn('[activity] unavailable', error)
  }
}
