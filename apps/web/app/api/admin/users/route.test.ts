import { beforeEach, describe, expect, it, vi } from 'vitest'

const requireSuperAdmin = vi.fn()
const listUsers = vi.fn(async () => ({ users: [], total: 0 }))
const setUserAccess = vi.fn()
const signOutUser = vi.fn()
vi.mock('@/lib/auth/route-handler', () => ({ requireSuperAdmin }))
vi.mock('@vibesboard/tenants', () => ({
  listUsers,
  setUserAccess,
  signOutUser
}))
vi.mock('@vibesboard/adapter-postgres/client', () => ({
  getMigrateDb: () => 'db'
}))

const { GET } = await import('./route')
const { PATCH } = await import('./[id]/route')
const { DELETE } = await import('./[id]/sessions/route')

const params = { params: Promise.resolve({ id: 'u1' }) }
const patch = (body: string) =>
  PATCH(
    new Request('http://localhost/api/admin/users/u1', {
      method: 'PATCH',
      body
    }),
    params
  )
const signOut = () =>
  DELETE(new Request('http://localhost/api/admin/users/u1/sessions'), params)

beforeEach(() => {
  vi.clearAllMocks()
  requireSuperAdmin.mockResolvedValue({ ok: true, user: { id: 'boss' } })
  setUserAccess.mockResolvedValue({ ok: true })
  signOutUser.mockResolvedValue({ ok: true })
})

describe('admin users API', () => {
  it('refuses anyone who is not a super admin', async () => {
    requireSuperAdmin.mockResolvedValue({
      ok: false,
      response: new Response(null, { status: 403 })
    })
    const list = await GET(new Request('http://localhost/api/admin/users'))
    expect(list.status).toBe(403)
    expect((await patch('{"disabled":true}')).status).toBe(403)
    expect((await signOut()).status).toBe(403)
    expect(listUsers).not.toHaveBeenCalled()
    expect(setUserAccess).not.toHaveBeenCalled()
    expect(signOutUser).not.toHaveBeenCalled()
  })

  it('searches and clamps a nonsense page', async () => {
    await GET(
      new Request('http://localhost/api/admin/users?search=ana&page=-2')
    )
    expect(listUsers).toHaveBeenCalledWith('db', { search: 'ana', page: 1 })
  })

  it('disables as the signed-in operator', async () => {
    expect((await patch('{"disabled":true}')).status).toBe(200)
    expect(setUserAccess).toHaveBeenCalledWith('db', {
      actorId: 'boss',
      userId: 'u1',
      disabled: true
    })
  })

  it.each(['{}', '{"disabled":"yes"}', 'not json'])(
    'rejects the body %s',
    async body => {
      expect((await patch(body)).status).toBe(400)
      expect(setUserAccess).not.toHaveBeenCalled()
    }
  )

  it.each([
    ['NOT_FOUND', 404],
    ['SELF', 400],
    ['SUPER_ADMIN', 409]
  ])('answers %s with %i', async (code, status) => {
    setUserAccess.mockResolvedValue({ ok: false, code })
    signOutUser.mockResolvedValue({ ok: false, code })
    expect((await patch('{"disabled":true}')).status).toBe(status)
    expect((await signOut()).status).toBe(status)
  })

  it('signs a person out', async () => {
    expect((await signOut()).status).toBe(200)
    expect(signOutUser).toHaveBeenCalledWith('db', {
      actorId: 'boss',
      userId: 'u1'
    })
  })
})
