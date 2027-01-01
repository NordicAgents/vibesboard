import { beforeEach, expect, it, vi } from 'vitest'
import { POST } from './route'

const config = {
  enabled: true,
  calendarConnectionId: 'calendar',
  timezone: 'UTC',
  defaultDurationMinutes: 30
}
const agent = {
  id: 'agent',
  tenantId: 'tenant',
  allowAnonymous: true,
  schedulingConfig: config
}
const start = '2099-01-05T10:00:00.000Z'
const id = 'bf05fec0-6c8c-4861-8223-c7f1347a1ad7'
const book = {
  action: 'book',
  date: '2099-01-05',
  start,
  name: 'Test',
  email: 'test@example.com'
}
const visitor = vi.fn()
const availability = vi.fn()
const list = vi.fn()
const build = vi.fn()
vi.mock('@vibesboard/agents/server', () => ({ getAgentById: () => agent }))
vi.mock('@vibesboard/agents/conversations', () => ({
  ensureConversation: () => ({ id: 'c' })
}))
vi.mock('@vibesboard/ai/actions/appointments/tools', () => ({
  buildAppointmentsTools: (ctx: unknown) => build(ctx)
}))
vi.mock('@vibesboard/policy/features', () => ({ isFeatureEnabled: () => true }))
vi.mock('@vibesboard/policy/rate-limit', () => ({
  getRateLimitSalt: () => '',
  getTrustedClientAddress: () => null,
  consumeRateLimit: () => ({ allowed: true })
}))
vi.mock('@vibesboard/scheduling/bookings', () => ({
  listVisitorBookings: (...args: unknown[]) => list(...args)
}))
vi.mock('@vibesboard/scheduling/connections', () => ({
  getCalendarConnection: () => ({ status: 'active' }),
  getValidAccessToken: () => 'test'
}))
vi.mock('@vibesboard/scheduling/providers', () => ({
  createProvider: () => ({ checkAvailability: availability })
}))
vi.mock('@/lib/access-gate', () => ({ hasValidAccessCookie: () => false }))
vi.mock('@/lib/agent-cookies', () => ({
  getExternalSessionId: () => visitor(),
  ensureExternalSessionId: () => visitor()
}))

const post = (body: object) =>
  POST(
    new Request('http://localhost/api/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timezone: 'UTC', minutes: 30, ...body })
    }),
    { params: Promise.resolve({ agentId: 'agent' }) }
  )
beforeEach(() => {
  vi.resetAllMocks()
  agent.allowAnonymous = true
  visitor.mockReturnValue('browser')
  availability.mockResolvedValue([{ start }])
  list.mockResolvedValue([])
})
it('enforces access protection before fetching any slots', async () => {
  agent.allowAnonymous = false
  expect((await post(book)).status).toBe(403)
  expect(availability).not.toHaveBeenCalled()
})
it('requires valid details, an established session and current settings', async () => {
  expect((await post({ ...book, email: 'bad' })).status).toBe(400)
  expect((await post({ ...book, minutes: 60 })).status).toBe(412)
  visitor.mockReturnValue(null)
  expect((await post(book)).status).toBe(403)
  expect(build).not.toHaveBeenCalled()
})
it('rejects a stale time before writing anything', async () => {
  availability.mockResolvedValue([])
  expect((await post(book)).status).toBe(409)
  expect(build).not.toHaveBeenCalled()
})
it('does not let another visitor cancel by id', async () => {
  expect((await post({ action: 'cancel', id, original: start })).status).toBe(
    409
  )
  expect(list).toHaveBeenCalledWith('tenant', 'agent', 'browser')
  expect(build).not.toHaveBeenCalled()
})
it('requires a persisted appointment and sends only public fields', async () => {
  const saved = {
    id,
    calendarConnectionId: 'calendar',
    externalEventId: 'private',
    startTime: start,
    attendeeName: 'Test',
    attendeeEmail: book.email
  }
  build.mockImplementation(ctx => [
    {
      function: { name: 'book_appointment' },
      execute: () => {
        ctx.onAppointmentChange(id)
        list.mockResolvedValue([saved])
        return 'Appointment booked successfully!'
      }
    }
  ])
  const res = await post(book)
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({
    appointment: { id, start, name: 'Test', email: book.email }
  })
  expect(build.mock.calls[0][0].visitor).toEqual({
    conversationId: 'c',
    externalId: 'browser'
  })
})
it('does not treat a success string alone as proof of a booking', async () => {
  build.mockResolvedValue([
    {
      function: { name: 'book_appointment' },
      execute: () => 'Appointment booked successfully!'
    }
  ])
  expect((await post(book)).status).toBe(503)
})
