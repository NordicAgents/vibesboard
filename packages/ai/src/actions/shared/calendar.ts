// lib/agent/actions/shared/calendar.ts
import { fetchWithRetry } from '@vibesboard/utils'

const GOOGLE_CALENDAR_API = 'https://www.googleapis.com/calendar/v3'

// ─── Types ──────────────────────────────────────────────────────────

export interface BusySlot {
  start: number  // ms timestamp
  end: number    // ms timestamp
}

// ─── Date parsing ───────────────────────────────────────────────────

/**
 * Parse a wall-clock datetime string as UTC.
 * Handles: YYYY-MM-DD, YYYY-MM-DDTHH:MM, full ISO with Z or offset.
 */
export function parseWallClock(datetime: string): Date {
  const iso = datetime.includes('T') ? datetime : `${datetime}T00:00:00`
  return new Date(iso.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso}Z`)
}

/**
 * The moment a wall-clock time stands for in a time zone. A time that names its
 * own offset is used as it is. Returns null when it is not a valid time.
 */
export function wallClockToInstant(datetime: string, timezone: string): Date | null {
  const asUtc = parseWallClock(datetime)
  if (isNaN(asUtc.getTime())) return null
  if (/(Z|[+-]\d{2}:\d{2})$/.test(datetime)) return asUtc
  // Look up the offset twice: the first guess can fall on the other side of a
  // clock change.
  const offsetAt = (ms: number) => {
    const local = new Date(ms).toLocaleString('sv-SE', { timeZone: timezone })
    return Date.parse(`${local.replace(' ', 'T')}Z`) - Math.floor(ms / 1000) * 1000
  }
  const guess = asUtc.getTime() - offsetAt(asUtc.getTime())
  return new Date(asUtc.getTime() - offsetAt(guess))
}

/** The calendar date (YYYY-MM-DD) of a moment in a time zone. */
export function localDate(instant: Date, timezone: string): string {
  return instant.toLocaleDateString('sv-SE', { timeZone: timezone })
}

// ─── Conflict detection ─────────────────────────────────────────────

export function hasConflict(busySlots: BusySlot[], startMs: number, endMs: number): boolean {
  return busySlots.some(b => startMs < b.end && endMs > b.start)
}

// ─── FreeBusy query ─────────────────────────────────────────────────

/**
 * Query Google Calendar freeBusy API for busy slots in a time range.
 * Used by both Appointments and Booking modules.
 */
export async function checkFreeBusy(
  accessToken: string,
  calendarId: string,
  timeMin: Date,
  timeMax: Date
): Promise<BusySlot[]> {
  const res = await fetchWithRetry(`${GOOGLE_CALENDAR_API}/freeBusy`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      timeMin: timeMin.toISOString(),
      timeMax: timeMax.toISOString(),
      items: [{ id: calendarId }]
    }),
    timeoutMs: 10_000,
    maxAttempts: 3,
    baseDelayMs: 500
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Calendar freeBusy API error ${res.status}: ${body}`)
  }
  const data = await res.json()
  const raw: Array<{ start: string; end: string }> = data?.calendars?.[calendarId]?.busy ?? []
  return raw
    .map(s => ({ start: new Date(s.start).getTime(), end: new Date(s.end).getTime() }))
    .sort((a, b) => a.start - b.start)
}

// ─── Display formatting ─────────────────────────────────────────────

export function formatSlotDisplay(isoDate: string, timezone: string): string {
  try {
    return new Date(isoDate).toLocaleString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: timezone,
      timeZoneName: 'short'
    })
  } catch {
    return isoDate
  }
}

export function formatDateRange(startMs: number, durationMs: number, timezone: string): string {
  const fmt = (ms: number) =>
    new Date(ms).toLocaleString('en-US', {
      timeZone: timezone,
      dateStyle: 'medium',
      timeStyle: 'short'
    })
  return `${fmt(startMs)} → ${fmt(startMs + durationMs)}`
}
