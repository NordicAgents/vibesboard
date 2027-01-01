import { beforeEach, describe, expect, it, vi } from 'vitest'

const checkAvailability = vi.fn()
const updateEvent = vi.fn()
const createEvent = vi.fn(async () => ({ eventId: 'e1' }))
const findActiveBookingByAttendee = vi.fn(async (): Promise<unknown> => null)
vi.mock('@vibesboard/scheduling/providers', () => ({
  createProvider: () => ({ checkAvailability, createEvent, updateEvent, hasConflict: async () => false })
}))
vi.mock('@vibesboard/scheduling/connections', () => ({
  getCalendarConnection: async () => ({ id: 'c1', provider: 'google_calendar' }),
  getValidAccessToken: async () => 'token'
}))
vi.mock('@vibesboard/scheduling/bookings', () => ({
  withCalendarLock: async (_tenant: string, _connection: string, fn: (db: unknown) => unknown) => fn({}),
  hasAppointmentOverlap: async () => false,
  findActiveBookingByAttendee,
  setBookingStatus: vi.fn(),
  upsertBooking: async (b: Record<string, unknown>) => b
}))

const { buildAppointmentsTools } = await import('./tools.ts')

const tools = await buildAppointmentsTools({
  agent: { id: 'a1', tenantId: 't1' },
  action: {
    connectionId: 'c1',
    config: {
      timezone: 'Europe/Stockholm',
      defaultDurationMinutes: 30,
      bufferMinutes: 0,
      availableHours: { start: '09:00', end: '17:00' },
      availableDays: [1, 2, 3, 4, 5],
      meetingTitleTemplate: 'Visit {{name}}',
      createMeetLink: false
    }
  }
} as never)
const book = tools.find(t => t.function.name === 'book_appointment')!
const request = {
  start_time: '2099-07-01T14:00:00',
  attendee_name: 'Anna',
  attendee_email: 'anna@test.dev'
}
const slot = { start: '2099-07-01T12:00:00.000Z', end: '2099-07-01T12:30:00.000Z' }

beforeEach(() => {
  vi.clearAllMocks()
  checkAvailability.mockResolvedValue([slot])
})

describe('appointment tools', () => {
  it('reads the time in the business time zone, not the server one', async () => {
    expect(await book.execute(request, {} as never)).toMatch(/booked successfully/)
    expect(createEvent).toHaveBeenCalledWith(
      expect.objectContaining({ startTime: slot.start, endTime: slot.end })
    )
  })

  it('only excludes the matched calendar event when shortening a booking', async () => {
    const move = tools.find(t => t.function.name === 'reschedule_appointment')!
    findActiveBookingByAttendee.mockResolvedValueOnce({
      id: 'b1', calendarConnectionId: 'c1', externalEventId: 'original', startTime: slot.start,
      endTime: '2099-07-01T13:00:00.000Z', attendeeName: 'Anna'
    })
    expect(await move.execute({
      original_start_time: request.start_time,
      new_start_time: request.start_time,
      duration_minutes: 30,
      attendee_email: request.attendee_email
    }, {} as never)).toMatch(/rescheduled successfully/)
    expect(checkAvailability).toHaveBeenCalledWith(
      expect.objectContaining({ excludeEventId: 'original' })
    )
    expect(updateEvent).toHaveBeenCalledWith('original', expect.objectContaining({ endTime: slot.end }))
  })

  it('refuses a time that is no longer free, without touching the calendar', async () => {
    checkAvailability.mockResolvedValue([])
    expect(await book.execute(request, {} as never)).toMatch(/NOT booked/)
    expect(createEvent).not.toHaveBeenCalled()
  })

  it('finds an earlier booking on a retry instead of making a second', async () => {
    findActiveBookingByAttendee.mockResolvedValueOnce({
      startTime: slot.start,
      attendeeName: 'Anna'
    })
    expect(await book.execute(request, {} as never)).toMatch(/Already booked/)
    expect(createEvent).not.toHaveBeenCalled()
  })

  it("gives visitors no way to list other people's appointments", () => {
    expect(tools.map(t => t.function.name)).not.toContain('list_appointments')
  })
})
