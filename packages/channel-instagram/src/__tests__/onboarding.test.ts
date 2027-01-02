import { afterEach, it, expect, vi } from 'vitest'
import { discoverAccounts, connectDirectInstagram } from '../accounts.ts'
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
it('offers every linked Page without auto-connecting the first', async () => {
  vi.stubEnv('NEXT_PUBLIC_META_APP_ID', 'app')
  vi.stubEnv('META_APP_SECRET', 'secret')
  const results = [
    { access_token: 'short' },
    { access_token: 'long' },
    {
      data: [
        { id: '1', name: 'A', access_token: 'one' },
        { id: '2', name: 'B', access_token: 'two' }
      ]
    },
    { id: 'me' },
    { instagram_business_account: { id: '3', username: 'first' } },
    { instagram_business_account: { id: '4', username: 'second' } }
  ]
  vi.stubGlobal('fetch', async () => Response.json(results.shift()))
  expect((await discoverAccounts('code')).map(c => c.label)).toEqual([
    '@first · A',
    '@second · B'
  ])
})
it('does not save a direct Instagram account if subscription fails', async () => {
  vi.stubEnv('NEXT_PUBLIC_INSTAGRAM_APP_ID', 'app')
  vi.stubEnv('INSTAGRAM_APP_SECRET', 'secret')
  const results = [
    { access_token: 'short' },
    { access_token: 'long' },
    { id: '12', user_id: '34', username: 'ada' },
    { success: false }
  ]
  const request = vi.fn(async () => Response.json(results.shift()))
  vi.stubGlobal('fetch', request)
  const db = {
    select: () => db,
    from: () => db,
    where: () => db,
    limit: () => [],
    insert: vi.fn()
  }
  await expect(
    connectDirectInstagram(
      {
        tenantId: 'tenant',
        userId: 'user',
        code: 'code',
        redirectUri: 'https://example.com'
      },
      db as never
    )
  ).rejects.toThrow('Subscription failed')
  expect(db.insert).not.toHaveBeenCalled()
  expect(request).toHaveBeenLastCalledWith(
    expect.stringContaining('/34/subscribed_apps'),
    expect.objectContaining({ method: 'POST' })
  )
})
