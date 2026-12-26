import { beforeEach, describe, expect, it, vi } from 'vitest'

const TENANT_ID = '11111111-1111-4111-8111-111111111111'
let role = 'MEMBER'
vi.mock('@/lib/auth/route-handler', () => ({
  requireAuth: async () => ({
    ok: true as const,
    user: { id: 'member-1', email: 'member@example.test', name: null }
  })
}))
vi.mock('@/lib/tenant-context', () => ({
  getActiveTenant: async () => TENANT_ID,
  // Only the caller's own membership is visible, as in the real query.
  listUserWorkspaces: async (_userId: string, tenantId?: string) =>
    tenantId === TENANT_ID ? [{ id: TENANT_ID, role }] : []
}))
vi.mock('@vibesboard/policy/features', () => ({
  isFeatureEnabled: async () => true
}))

const deleteDataConnectionMock = vi.fn(async (..._args: unknown[]) => undefined)
const updateDataConnectionMock = vi.fn(async (..._args: unknown[]) => undefined)
vi.mock('@vibesboard/data/connections', () => ({
  getDataConnection: async () => ({ id: 'connection-1' }),
  deleteDataConnection: (...args: unknown[]) => deleteDataConnectionMock(...args),
  updateDataConnection: (...args: unknown[]) => updateDataConnectionMock(...args)
}))
vi.mock('@vibesboard/data/validate-webhook-url', () => ({
  validateWebhookUrl: () => ({ ok: true })
}))

const { DELETE, PATCH } = await import('./route.ts')
const context = { params: Promise.resolve({ id: 'connection-1' }) }

beforeEach(() => {
  role = 'MEMBER'
  deleteDataConnectionMock.mockClear()
  updateDataConnectionMock.mockClear()
})

describe('data connection administration', () => {
  it('refuses deletion by a non-admin tenant member', async () => {
    const response = await DELETE(new Request('http://localhost'), context)

    expect(response.status).toBe(403)
    expect(deleteDataConnectionMock).not.toHaveBeenCalled()
  })

  it('refuses updates by a non-admin tenant member', async () => {
    const response = await PATCH(
      new Request('http://localhost', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'redirected' })
      }),
      context
    )

    expect(response.status).toBe(403)
    expect(updateDataConnectionMock).not.toHaveBeenCalled()
  })

  it('refuses an admin acting on a workspace they do not belong to', async () => {
    role = 'TENANT_ADMIN'
    const other = '22222222-2222-4222-8222-222222222222'
    const response = await DELETE(
      new Request('http://localhost?tenant_id=' + other),
      context
    )

    expect(response.status).toBe(403)
    expect(deleteDataConnectionMock).not.toHaveBeenCalled()
  })

  it('lets a workspace admin delete a connection', async () => {
    role = 'TENANT_ADMIN'
    const response = await DELETE(new Request('http://localhost'), context)

    expect(response.ok).toBe(true)
    expect(deleteDataConnectionMock).toHaveBeenCalledOnce()
  })
})
