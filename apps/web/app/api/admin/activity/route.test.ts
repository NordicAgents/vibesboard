import { beforeEach, describe, expect, it, vi } from 'vitest'

const requireSuperAdmin = vi.fn()
const getActivitySummary = vi.fn(async () => ({ activeUsers: {} }))
const listActivity = vi.fn(async () => ({ events: [], total: 0 }))
const listUserActivity = vi.fn(async () => ({ users: [], total: 0 }))
vi.mock('@/lib/auth/route-handler', () => ({ requireSuperAdmin }))
vi.mock('@vibesboard/tenants', () => ({
  getActivitySummary,
  listActivity,
  listUserActivity
}))
vi.mock('@vibesboard/adapter-postgres/client', () => ({
  getMigrateDb: () => 'db'
}))

const { GET } = await import('./route')
const get = (query = '') =>
  GET(new Request(`http://localhost/api/admin/activity${query}`))

beforeEach(() => {
  vi.clearAllMocks()
  requireSuperAdmin.mockResolvedValue({ ok: true, user: { id: 'admin' } })
})

describe('GET /api/admin/activity', () => {
  it('refuses anyone who is not a super admin', async () => {
    requireSuperAdmin.mockResolvedValue({
      ok: false,
      response: new Response(null, { status: 403 })
    })
    expect((await get('?view=events')).status).toBe(403)
    expect(listActivity).not.toHaveBeenCalled()
  })

  it('returns the summary by default', async () => {
    const res = await get()
    expect(await res.json()).toEqual({ activeUsers: {} })
    expect(getActivitySummary).toHaveBeenCalledWith('db')
  })

  it('passes event filters and clamps a nonsense page', async () => {
    await get('?view=events&userId=u1&action=agent.created&page=-3')
    expect(listActivity).toHaveBeenCalledWith('db', {
      userId: 'u1',
      action: 'agent.created',
      page: 1
    })
  })

  it('searches people', async () => {
    await get('?view=people&search=ana&page=2')
    expect(listUserActivity).toHaveBeenCalledWith('db', {
      search: 'ana',
      page: 2
    })
  })
})
