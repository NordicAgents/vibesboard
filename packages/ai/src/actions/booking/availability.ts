export interface BookingCalendarEvent {
  id: string
  summary: string
  start: string
  end: string
}

export interface ResourceAvailabilityResult {
  resourceName: string
  available: boolean
}

function parseDateBoundary(value: string, timezone?: string): number {
  // Google uses bare dates for all-day events and instants for timed events.
  // Compare both on the room's local clock, including daylight saving changes.
  if (timezone && value.includes('T') && /(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    const clock = new Intl.DateTimeFormat('sv-SE', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    })
    value = clock.format(new Date(value)).replace(' ', 'T')
  }
  const iso = value.includes('T') ? value : `${value}T00:00:00`
  return new Date(
    iso.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(iso) ? iso : `${iso}Z`
  ).getTime()
}

export function findOverlappingCalendarEvents<T extends BookingCalendarEvent>(
  events: T[],
  start: string,
  end: string,
  timezone?: string
): T[] {
  const startMs = parseDateBoundary(start)
  const endMs = parseDateBoundary(end)

  return events.filter((event) => {
    const eventStart = parseDateBoundary(event.start, timezone)
    const eventEnd = parseDateBoundary(event.end, timezone)
    return startMs < eventEnd && endMs > eventStart
  })
}

export function formatMultiResourceAvailability({
  startDatetime,
  endDatetime,
  timezone,
  results
}: {
  startDatetime: string
  endDatetime: string
  timezone: string
  results: ResourceAvailabilityResult[]
}): string {
  const lines = results
    .map(
      (result) =>
        `- ${result.resourceName}: ${result.available ? 'available' : 'unavailable'}`
    )
    .join('\n')

  return `Availability from ${startDatetime} to ${endDatetime} (${timezone}):\n${lines}`
}
