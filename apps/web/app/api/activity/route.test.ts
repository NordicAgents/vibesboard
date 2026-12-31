import { beforeEach, describe, expect, it, vi } from 'vitest'

const requireAuth = vi.fn()
const trackActivity = vi.fn()
vi.mock('@/lib/auth/route-handler', () => ({ requireAuth }))
vi.mock('@/lib/activity', () => ({ trackActivity }))

const { POST } = await import('./route')

const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/activity', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body)
    })
  )

beforeEach(() => {
  vi.clearAllMocks()
  requireAuth.mockResolvedValue({ ok: true, user: { id: 'user-1' } })
})

describe('POST /api/activity', () => {
  it('records the screen a signed-in person opened', async () => {
    const res = await post({ path: '/agents/123/conversations?q=private' })
    expect(res.status).toBe(204)
    expect(trackActivity).toHaveBeenCalledWith({
      action: 'page.viewed',
      userId: 'user-1',
      detail: '/agents/:id/conversations'
    })
  })

  it('ignores visitors who are not signed in', async () => {
    requireAuth.mockResolvedValue({ ok: false })
    const res = await post({ path: '/agents' })
    expect(res.status).toBe(204)
    expect(trackActivity).not.toHaveBeenCalled()
  })

  it.each([{ path: '/invite/secret-token' }, { path: 42 }, {}, 'not json'])(
    'ignores %j',
    async body => {
      const res = await post(body)
      expect(res.status).toBe(204)
      expect(trackActivity).not.toHaveBeenCalled()
    }
  )
})
