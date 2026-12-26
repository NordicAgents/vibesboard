import { beforeEach, describe, expect, it, vi } from 'vitest'

const testWorkspace = {
  id: '019340aa-abcd-7def-8910-abcdef000001',
  name: 'Studio',
  slug: 'studio',
  role: 'MEMBER',
  isPersonal: false
}
const cookieId = '019340aa-abcd-7def-8910-abcdef000002'
const signedIn = { ok: true, user: { id: 'member' } }
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  cookie: vi.fn(),
  workspaces: vi.fn(),
  notifications: vi.fn(),
  markRead: vi.fn(),
  count: vi.fn(),
  bookings: vi.fn(),
  appointments: vi.fn(),
  agentBookings: vi.fn(),
  lookup: vi.fn(),
  connections: vi.fn()
}))

vi.mock('@/lib/auth/route-handler', () => ({ requireAuth: mocks.auth }))
vi.mock('@/lib/tenant-context', () => ({
  getActiveTenant: mocks.cookie,
  listUserWorkspaces: mocks.workspaces
}))
vi.mock('@vibesboard/agents/notifications-db', () => ({
  listNotifications: mocks.notifications,
  markNotificationsRead: mocks.markRead,
  countUnreadNotifications: mocks.count
}))
vi.mock('@vibesboard/scheduling/bookings', () => ({
  listUpcomingBookings: mocks.appointments
}))
vi.mock('@vibesboard/booking-enquiries', () => ({
  listEnquiriesForTenant: mocks.bookings,
  listEnquiriesForAgent: mocks.agentBookings
}))
vi.mock('@vibesboard/agents/server', () => ({
  getAgentForMember: mocks.lookup
}))
vi.mock('@vibesboard/policy/features', () => ({
  isFeatureEnabled: async () => true
}))
vi.mock('@vibesboard/scheduling/connections', () => ({
  getCalendarConnections: mocks.connections
}))

import { GET as appointments } from '@/app/api/mobile/v1/bookings/route'
import { GET as workspaces } from './route'
import {
  GET as notifications,
  PATCH as markRead
} from '@/app/api/notifications/route'
import { GET as count } from '@/app/api/notifications/count/route'
import { GET as bookings } from '@/app/api/booking-enquiries/route'
import { GET as connections } from '@/app/api/scheduling/connections/route'

const selected = '?tenant_id=' + testWorkspace.id
const request = (query = selected, init?: RequestInit) =>
  new Request('https://example.test/api/' + query, init)

beforeEach(() => {
  vi.resetAllMocks()
  mocks.auth.mockResolvedValue(signedIn)
  mocks.workspaces.mockResolvedValue([testWorkspace])
  mocks.cookie.mockResolvedValue(cookieId)
  mocks.notifications.mockResolvedValue([])
  mocks.count.mockResolvedValue(3)
  mocks.bookings.mockResolvedValue([{ id: 'booking' }])
})

describe('mobile workspace selection', () => {
  it('uses the authenticated user for workspace discovery', async () => {
    const res = await workspaces()
    expect(await res.json()).toEqual({ workspaces: [testWorkspace] })
    expect(mocks.workspaces).toHaveBeenCalledWith('member')
    expect(mocks.cookie).not.toHaveBeenCalled()
  })

  it('requires a session before workspace discovery or data access', async () => {
    mocks.auth.mockResolvedValue({
      ok: false,
      response: new Response(null, { status: 401 })
    })
    expect((await workspaces()).status).toBe(401)
    expect((await notifications(request())).status).toBe(401)
    expect(mocks.workspaces).not.toHaveBeenCalled()
  })

  it('rejects stale or forged selections before reading or updating data', async () => {
    mocks.workspaces.mockResolvedValue([])
    for (const handler of [
      notifications,
      count,
      bookings,
      appointments,
      markRead,
      connections
    ]) {
      expect((await handler(request())).status).toBe(403)
    }
    expect(mocks.workspaces).toHaveBeenCalledWith('member', testWorkspace.id)
    expect(mocks.notifications).not.toHaveBeenCalled()
    expect(mocks.markRead).not.toHaveBeenCalled()
    expect(mocks.count).not.toHaveBeenCalled()
    expect(mocks.bookings).not.toHaveBeenCalled()
    expect(mocks.appointments).not.toHaveBeenCalled()
    expect(mocks.connections).not.toHaveBeenCalled()
    expect(mocks.cookie).not.toHaveBeenCalled()
  })

  it.each([
    '?tenant_id=',
    '?tenant_id=malformed',
    selected + '&tenant_id=other'
  ])(
    'rejects malformed selections without reverting to cookies (%s)',
    async query => {
      expect((await notifications(request(query))).status).toBe(400)
      expect(mocks.workspaces).not.toHaveBeenCalled()
      expect(mocks.cookie).not.toHaveBeenCalled()
    }
  )

  it('rechecks the cookie workspace for web clients', async () => {
    mocks.workspaces.mockResolvedValue([])
    expect((await count(request(''))).status).toBe(403)
    expect(mocks.cookie).toHaveBeenCalledWith('member')
    expect(mocks.workspaces).toHaveBeenCalledWith('member', cookieId)
    expect(mocks.count).not.toHaveBeenCalled()
  })

  it('scopes notification reads and writes to the requested membership', async () => {
    expect(await (await count(request())).json()).toEqual({ count: 3 })
    await notifications(request(selected + '&unread=true&limit=8'))
    const id = '019340aa-abcd-7def-8910-abcdef000003'
    const result = await markRead(
      request(selected, {
        method: 'PATCH',
        body: JSON.stringify({ ids: [id] })
      })
    )
    expect(result.status).toBe(200)
    expect(mocks.notifications).toHaveBeenCalledWith(testWorkspace.id, {
      limit: 8,
      unreadOnly: true
    })
    expect(mocks.markRead).toHaveBeenCalledWith(testWorkspace.id, [id])
    expect(mocks.count).toHaveBeenCalledWith(testWorkspace.id)
    expect(mocks.cookie).not.toHaveBeenCalled()
  })

  it('lists recent workspace bookings and rejects other workspaces’ agents', async () => {
    expect(await (await bookings(request())).json()).toEqual({
      enquiries: [{ id: 'booking' }]
    })
    expect(mocks.bookings).toHaveBeenCalledWith(testWorkspace.id, 100)
    expect(
      (await bookings(request(selected + '&agentId=foreign'))).status
    ).toBe(404)
    expect(mocks.lookup).toHaveBeenCalledWith(testWorkspace.id, 'foreign')
    expect(mocks.agentBookings).not.toHaveBeenCalled()
  })

  it('requests appointments only for the selected workspace', async () => {
    mocks.appointments.mockResolvedValue([{ id: 'appointment' }])
    expect(await (await appointments(request())).json()).toEqual({
      bookings: [{ id: 'appointment' }]
    })
    expect(mocks.appointments).toHaveBeenCalledWith(testWorkspace.id)
  })

  it('requires an admin role for calendar connections and removes tokens', async () => {
    expect((await connections(request())).status).toBe(403)
    expect(mocks.connections).not.toHaveBeenCalled()
    mocks.workspaces.mockResolvedValue([
      { ...testWorkspace, role: 'TENANT_ADMIN' }
    ])
    mocks.connections.mockResolvedValue([
      { id: 'calendar', accessToken: 'private' }
    ])
    expect(await (await connections(request())).json()).toEqual({
      connections: [{ id: 'calendar' }]
    })
    expect(mocks.connections).toHaveBeenCalledWith(testWorkspace.id)
  })
})
