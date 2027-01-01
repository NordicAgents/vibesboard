import { randomUUID } from 'node:crypto'

import { describe, expect, it, vi, afterEach } from 'vitest'

import { withTestDb } from '@vibesboard/adapter-postgres/test-utils'
import {
  agents,
  conversations,
  calendarConnections,
  tenants,
  users
} from '@vibesboard/adapter-postgres/schema'

import { buildAppointmentsTools } from './tools.ts'
import type { ActionContext } from '../types.ts'
type TestDb = Parameters<Parameters<typeof withTestDb>[0]>[0]['adminDb']

// Seed a tenant + owner + agent + calendar connection using the BYPASSRLS
// admin connection. Returns the ids the booking functions need.
async function seed(adminDb: TestDb) {
  const u = randomUUID()
  const t = randomUUID()
  const a = randomUUID()
  const c = randomUUID()
  await adminDb.insert(users).values({ id: u, email: `o${u}@a.com`, name: 'O' })
  await adminDb.insert(tenants).values({
    id: t,
    name: 'Acme',
    slug: `acme-${t.slice(0, 8)}`,
    createdBy: u,
    isPersonal: false
  })
  await adminDb.insert(agents).values({
    id: a,
    tenantId: t,
    userId: u,
    name: 'A',
    slug: 'a'
  })
  await adminDb.insert(calendarConnections).values({
    id: c,
    tenantId: t,
    provider: 'google_calendar',
    name: 'w',
    calendarId: 'primary',
    accessTokenEncrypted: 'e',
    refreshTokenEncrypted: 'r',
    scopes: [],
    connectedBy: u
  })
  return { tenantId: t, agentId: a, connId: c }
}
let db: TestDb
let connection: { id: string; provider: string; calendarId: string }
vi.mock('@vibesboard/adapter-postgres/client', () => ({
  getMigrateDb: () => db
}))
vi.mock('@vibesboard/scheduling/connections', () => ({
  getCalendarConnection: () => connection,
  getValidAccessToken: () => 'fake'
}))
afterEach(() => vi.unstubAllGlobals())
const date = '2030-05-06',
  start = date + 'T10:00:00Z',
  next = date + 'T11:00:00Z'
async function setup(adminDb: TestDb) {
  db = adminDb
  const { tenantId, agentId, connId } = await seed(adminDb)
  connection = {
    id: connId,
    provider: 'google_calendar',
    calendarId: 'primary'
  }
  const calls: string[] = []
  let busy: string[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const method = init.method ?? 'GET'
    if (url.endsWith('/freeBusy'))
      return Response.json({ calendars: { primary: { busy: [] } } })
    if (method === 'GET')
      return Response.json({ items: busy.map(id => ({ id, start: { dateTime: next }, end: { dateTime: date + 'T11:30:00Z' } })) })
    calls.push(method)
    return method === 'DELETE'
      ? new Response(null, { status: 204 })
      : Response.json({ id: 'evt' + calls.length })
  })
  const visitor = { conversationId: randomUUID(), externalId: randomUUID() }
  await adminDb.insert(conversations).values({ id: visitor.conversationId, agentId, tenantId, externalId: visitor.externalId })
  const tools = await buildAppointmentsTools({
    visitor,
    agent: { tenantId, id: agentId } as ActionContext['agent'],
    action: {
      id: 'appointments',
      type: 'appointments',
      enabled: true,
      connectionId: connId,
      config: {
        timezone: 'UTC',
        meetingTitleTemplate: 'Call',
        defaultDurationMinutes: 30,
        availableDays: [1],
        availableHours: { start: '09:00', end: '17:00' },
        bufferMinutes: 0
      }
    }
  })
  const run = (name: string, args: Record<string, string>) =>
    tools.find(t => t.function.name === name)!.execute(args, {})
  const book = (attendee_email: string, start_time = start) =>
    run('book_appointment', {
      start_time,
      attendee_email,
      attendee_name: 'Alice'
    })
  return {
    run,
    book,
    calls,
    setBusy: (ids: string[]) => {
      busy = ids
    }
  }
}
describe('appointment actions', () => {
  it('serializes competing requests even before Google reflects the first event', () =>
    withTestDb(async ({ adminDb }) => {
      const { book, calls, run } = await setup(adminDb)
      const results = await Promise.all([
        book('a@example.com'),
        book('b@example.com')
      ])
      expect(
        results.filter(x => x.includes('booked successfully'))
      ).toHaveLength(1)
      expect(await book('c@example.com', date + 'T10:15:00Z')).toContain(
        'unavailable'
      )
      expect(calls).toEqual(['POST'])
      expect(await book('d@example.com', date + 'T10:30:00Z')).toContain(
        'booked successfully'
      )
      expect(
        await run('reschedule_appointment', {
          attendee_email: 'd@example.com',
          original_start_time: date + 'T10:30:00Z',
          new_start_time: start
        })
      ).toContain('unavailable')
      expect(calls).toEqual(['POST', 'POST'])
    }))
  it('checks Google, books, lists, moves and cancels, freeing the slot', () =>
    withTestDb(async ({ adminDb }) => {
      const { book, calls, run, setBusy } = await setup(adminDb)
      const attendee_email = 'a@example.com'
      const availability = await run('check_availability', { date })
      expect(availability).toContain('Available')
      expect(availability).toContain('4:30 PM')
      setBusy(['external'])
      expect(await book(attendee_email)).toContain('unavailable')
      setBusy([])
      expect(await book(attendee_email)).toContain('booked successfully')
      expect(
        await run('list_appointments', { date, attendee_email })
      ).toContain('Alice')
      const move = () =>
        run('reschedule_appointment', {
          attendee_email,
          original_start_time: start,
          new_start_time: next
        })
      setBusy(['external'])
      expect(await move()).toContain('unavailable')
      setBusy(['evt1'])
      expect(await move()).toContain('rescheduled successfully')
      expect(
        await run('cancel_appointment', { attendee_email, start_time: next })
      ).toContain('cancelled successfully')
      setBusy([])
      expect(await book(attendee_email, next)).toContain('booked successfully')
      expect(calls).toEqual(['POST', 'PATCH', 'DELETE', 'POST'])
    }))
})
