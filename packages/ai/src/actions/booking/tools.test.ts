import { expect, it, vi } from 'vitest'
import { buildBookingTools } from './tools.ts'

const events: any[] = []
let queue = Promise.resolve()
vi.mock('@vibesboard/scheduling/bookings', () => ({
  withCalendarLock: vi.fn((_tenant, _connection, work) => {
    const next = queue.then(work)
    queue = next.then(() => undefined)
    return next
  })
}))
vi.mock('@vibesboard/scheduling/connections', () => ({
  getCalendarConnection: async () => ({ id: 'connection' }),
  getValidAccessToken: async () => 'test'
}))
vi.mock('@vibesboard/scheduling/providers', () => ({
  listCalendarEvents: async () => events.slice(),
  createCalendarEvent: async (_token: string, _calendar: string, body: any) => {
    const event = {
      id: 'one',
      summary: body.summary,
      start: body.start.date,
      end: body.end.date
    }
    events.push(event)
    return event
  }
}))
const resource = {
  name: 'Cedar',
  timezone: 'Europe/Stockholm',
  calendarConnectionId: 'connection',
  calendarId: 'cal'
}
const ctx = {
  agent: { tenantId: 'tenant' },
  action: { config: { mode: 'direct', resources: [resource] } }
} as any

it('serializes competing room writes around the conflict check', async () => {
  const tools = await buildBookingTools(ctx)
  const create = tools.find((t) => t.function.name === 'create_booking')!
  const book = () =>
    create.execute(
      {
        resource_name: 'Cedar',
        guest_name: 'QA',
        check_in_date: '2099-01-12',
        check_out_date: '2099-01-14'
      },
      {}
    )
  const replies = await Promise.all([book(), book()])
  expect(events).toHaveLength(1)
  expect(replies.join(' ')).toContain('overlapping')
})

it('only lets visitors check availability on an owner-managed calendar', async () => {
  const tools = await buildBookingTools({
    ...ctx,
    visitor: { externalId: 'guest' }
  })
  expect(tools.map((t) => t.function.name)).toEqual([
    'check_booking_availability'
  ])
})

it('accepts a checkout on the next guest’s arrival date in Stockholm', async () => {
  events.splice(0, events.length, {
    id: 'later',
    start: '2099-01-21',
    end: '2099-01-23'
  })
  const tools = await buildBookingTools(ctx)
  const check = tools.find(
    (t) => t.function.name === 'check_booking_availability'
  )!
  const result = await check.execute(
    {
      resource_name: 'Cedar',
      start_datetime: '2099-01-20T00:00',
      end_datetime: '2099-01-21T00:00'
    },
    {}
  )
  expect(result).toContain('Cedar is available')
})

it('never offers request or calendar writes in availability-only mode', async () => {
  const action = { id: 'legacy-calendar-availability', config: { mode: 'enquiry', resources: [resource] } }
  for (const visitor of [undefined, { externalId: 'guest' }]) {
    const tools = await buildBookingTools({ ...ctx, action, visitor })
    expect(tools.map(t => t.function.name)).toEqual(['check_booking_availability'])
  }
})
