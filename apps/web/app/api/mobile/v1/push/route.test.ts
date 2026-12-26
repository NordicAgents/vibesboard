import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireWorkspace: vi.fn(),
  getSession: vi.fn(),
  scope: vi.fn(),
  values: vi.fn(),
  db: vi.fn(),
  remove: vi.fn(),
  selection: vi.fn(),
  refresh: vi.fn()
}))

vi.mock('drizzle-orm', () => ({
  eq: (a: string, b: string) => [a, b],
  and: (...args: unknown[]) => args,
  asc: (v: string) => v
}))
vi.mock('@/lib/auth/workspace', () => ({
  requireWorkspace: mocks.requireWorkspace
}))
vi.mock('@vibesboard/adapter-better-auth', () => ({
  auth: { api: { getSession: mocks.getSession } }
}))
vi.mock('@vibesboard/adapter-postgres/client', () => ({ withDb: mocks.db }))
vi.mock('@vibesboard/adapter-postgres/schema', () => ({
  mobilePushDevices: {
    sessionId: 'sessionId',
    tenantId: 'tenantId',
    userId: 'userId'
  },
  agents: {
    id: 'id',
    tenantId: 'tenantId',
    name: 'name',
    totalResponseCount: 'totalResponseCount'
  }
}))
vi.mock('@vibesboard/adapter-postgres/tenant-context', () => ({
  withTenant: mocks.scope
}))

import { GET, PUT, DELETE, PATCH } from './route'
import { GET as directory } from '../agents/route'

function request(method: string, token = 'ExponentPushToken[phone-token]') {
  return new Request('https://example.org/api/mobile/v1/push?tenant_id=team', {
    method,
    ...(method === 'PUT' || method === 'PATCH'
      ? { body: JSON.stringify({ token, userId: 'other', sessionId: 'other' }) }
      : {})
  })
}
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('MOBILE_PUSH_ENABLED', 'true')
  mocks.requireWorkspace.mockResolvedValue({
    ok: true,
    user: { id: 'owner' },
    workspace: { id: 'team' }
  })
  mocks.getSession.mockResolvedValue({
    user: { id: 'owner' },
    session: { id: 'session' }
  })
  mocks.scope.mockImplementation((context, run) => run())
  mocks.values.mockReturnValue({ onConflictDoUpdate: vi.fn() })
  mocks.selection.mockReturnValue({
    from: () => ({
      where: () => ({ limit: () => [{ id: 'session' }], orderBy: () => [] })
    })
  })
  mocks.db.mockImplementation(fn =>
    fn({
      update: () => ({ set: () => ({ where: mocks.refresh }) }),
      insert: () => ({ values: mocks.values }),
      delete: () => ({ where: mocks.remove }),
      select: mocks.selection
    })
  )
})
afterEach(() => vi.unstubAllEnvs())

it('never accepts a client-supplied session or user and returns no device identifiers', async () => {
  const response = await PUT(request('PUT'))
  expect(mocks.scope).toHaveBeenCalledWith(
    { tenantId: 'team', userId: 'owner', isSuperAdmin: false },
    expect.any(Function)
  )
  expect(mocks.values).toHaveBeenCalledWith({
    tenantId: 'team',
    userId: 'owner',
    sessionId: 'session',
    token: 'ExponentPushToken[phone-token]'
  })
  expect(await response.json()).toEqual({ enabled: true, available: true })
  await DELETE(request('DELETE'))
  expect(mocks.remove).toHaveBeenCalledWith([
    ['sessionId', 'session'],
    ['userId', 'owner'],
    ['tenantId', 'team']
  ])
})
it('rejects unauthorized workspace access before touching any device or agent', async () => {
  mocks.requireWorkspace.mockResolvedValue({
    ok: false,
    response: new Response(null, { status: 403 })
  })
  for (const fn of [GET, PUT, DELETE, directory])
    expect((await fn(request('GET'))).status).toBe(403)
  expect(mocks.db).not.toHaveBeenCalled()
})
it('rejects invalid tokens, disabled delivery and mismatched authentication', async () => {
  expect((await PUT(request('PUT', 'https://example.org'))).status).toBe(400)
  vi.stubEnv('MOBILE_PUSH_ENABLED', 'false')
  expect((await PUT(request('PUT'))).status).toBe(403)
  mocks.getSession.mockResolvedValue({ user: { id: 'other' } })
  expect((await GET(request('GET'))).status).toBe(401)
  expect(mocks.db).not.toHaveBeenCalled()
})
it('limits the directory to display fields and scopes the RLS transaction', async () => {
  await directory(request('GET'))
  expect(mocks.selection).toHaveBeenCalledWith({
    id: 'id',
    name: 'name',
    totalResponseCount: 'totalResponseCount'
  })
  expect(mocks.scope).toHaveBeenCalledWith(
    { tenantId: 'team', userId: 'owner', isSuperAdmin: false },
    expect.any(Function)
  )
})

it('refreshing a push token cannot recreate a removed subscription', async () => {
  await PATCH(request('PATCH'))
  expect(mocks.refresh).toHaveBeenCalledWith([
    ['sessionId', 'session'],
    ['userId', 'owner'],
    ['tenantId', 'team']
  ])
  expect(mocks.values).not.toHaveBeenCalled()
})
