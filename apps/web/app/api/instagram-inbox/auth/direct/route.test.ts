import { NextRequest } from 'next/server'
import { vi, it, expect, afterEach } from 'vitest'
const connect = vi.hoisted(() => vi.fn(async () => ({ id: 'selected' })))
vi.mock('@/lib/auth/route-handler', () => ({
  requireAuth: async () => ({ ok: true, user: { id: 'member' } })
}))
vi.mock('@/lib/tenant-context', () => ({
  getActiveTenant: async () => 'workspace'
}))
vi.mock('@/lib/activity', () => ({ trackActivity: vi.fn() }))
vi.mock('@vibesboard/policy/features', () => ({
  isFeatureEnabled: async () => true
}))
vi.mock('@vibesboard/channel-instagram/accounts', () => ({
  connectDirectInstagram: connect
}))
vi.mock('@/lib/channel-choice', () =>
  vi.importActual('../../../../../lib/channel-choice.ts')
)
const { GET } = await import('./route')
afterEach(() => {
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})
it('binds Instagram authorization to an HTTP-only cookie and opens setup only after valid state', async () => {
  const origin = 'https://test.example'
  const callback = origin + '/api/instagram-inbox/auth/direct'
  vi.stubEnv('ENCRYPTION_KEY', 'test-key')
  vi.stubEnv('NEXT_PUBLIC_APP_URL', origin)
  vi.stubEnv('NEXT_PUBLIC_INSTAGRAM_APP_ID', 'app')
  vi.stubEnv('INSTAGRAM_APP_SECRET', 'secret')
  const start = await GET(
    new NextRequest(callback + '?start=1&tenant=workspace')
  )
  const url = new URL(start.headers.get('location')!)
  expect(url.hostname).toBe('www.instagram.com')
  expect(url.searchParams.get('redirect_uri')).toBe(callback)
  const cookie = start.cookies.get('instagram-login')!
  expect(cookie.httpOnly).toBe(true)
  const authorize = (state: string) => {
    const req = new NextRequest(callback + '?code=example&state=' + state)
    req.cookies.set(cookie.name, cookie.value)
    return GET(req)
  }
  expect((await authorize('wrong')).headers.get('location')).toContain(
    'login=failed'
  )
  expect(connect).not.toHaveBeenCalled()
  expect(
    (await authorize(url.searchParams.get('state')!)).headers.get('location')
  ).toBe(origin + '/instagram-inbox/accounts?setup=selected')
  expect(connect).toHaveBeenCalledOnce()
})
