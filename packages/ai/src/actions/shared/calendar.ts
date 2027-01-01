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
  const calendar = data?.calendars?.[calendarId]
  if (!Array.isArray(calendar?.busy) || calendar.errors?.length) {
    throw new Error('Could not verify calendar availability')
  }
  const raw: Array<{ start: string; end: string }> = calendar.busy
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

/** Resolve local clock input in the calendar's zone. Reject skipped DST times. */
export function parseCalendarTime(value: string, timeZone: string): Date {
  const wall = parseWallClock(value)
  if (/(Z|[+-]\d{2}:\d{2})$/.test(value) || timeZone === 'UTC') return wall
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone, hourCycle:'h23', year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', second:'2-digit'
  })
  let guess = wall.getTime()
  if (!Number.isFinite(guess)) return wall
  for (let i=0;i<4;i++) {
    const p = Object.fromEntries(fmt.formatToParts(guess).map(x=>[x.type,Number(x.value)]))
    const local = Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second,wall.getUTCMilliseconds())
    const delta = wall.getTime()-local
    if (!delta) return new Date(guess)
    guess += delta
  }
  return new Date(NaN)
}

// Older availability configurations have no timezone. Resolve only the
// selected calendar, including Google's "primary" alias, on first use.
export async function resolveCalendarZone(
  accessToken: string,
  calendarId: string,
  configured?: string
): Promise<string> {
  if (configured) return configured
  const response = await fetchWithRetry(
    `${GOOGLE_CALENDAR_API}/users/me/calendarList/${encodeURIComponent(calendarId || 'primary')}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  )
  if (!response.ok) throw new Error('Calendar metadata unavailable')
  const { timeZone } = await response.json()
  if (typeof timeZone !== 'string' || !timeZone) throw new Error('Calendar timezone unavailable')
  new Intl.DateTimeFormat('en', { timeZone })
  return timeZone
}
