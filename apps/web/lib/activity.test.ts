import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const recordActivity = vi.fn()
const getMigrateDb = vi.fn(() => 'db')
vi.mock('@vibesboard/adapter-postgres/activity', () => ({ recordActivity }))
vi.mock('@vibesboard/adapter-postgres/client', () => ({ getMigrateDb }))

const { trackActivity } = await import('./activity')
const event = { action: 'agent.created' as const, userId: 'user-1' }

beforeEach(() => {
  vi.clearAllMocks()
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe('trackActivity', () => {
  it('writes through the operator connection on a shared platform', async () => {
    vi.stubEnv('VIBESBOARD_MULTI_TENANT', 'true')
    await trackActivity(event)
    expect(recordActivity).toHaveBeenCalledWith('db', event)
  })

  it('does not even open a connection when self-hosted', async () => {
    vi.stubEnv('VIBESBOARD_MULTI_TENANT', '')
    await trackActivity(event)
    expect(getMigrateDb).not.toHaveBeenCalled()
  })

  it('swallows a connection problem', async () => {
    vi.stubEnv('VIBESBOARD_MULTI_TENANT', 'true')
    getMigrateDb.mockImplementationOnce(() => {
      throw new Error('no database')
    })
    await expect(trackActivity(event)).resolves.toBeUndefined()
  })
})
