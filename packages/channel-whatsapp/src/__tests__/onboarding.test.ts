import { afterEach, it, expect, vi } from 'vitest'
import {
  discoverAccounts,
  subscribeToWebhooks,
  selectPhone
} from '../accounts.ts'
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
it('lists authorized numbers without subscribing or registering until confirmation', async () => {
  vi.stubEnv('NEXT_PUBLIC_META_APP_ID', 'app')
  vi.stubEnv('META_APP_SECRET', 'secret')
  const results = [
    { access_token: 'user' },
    {
      data: {
        app_id: 'app',
        is_valid: true,
        granular_scopes: [
          { scope: 'whatsapp_business_messaging', target_ids: ['1', '2'] }
        ]
      }
    },
    { data: [{ id: 'a' }, { id: 'b' }] },
    { data: [{ id: 'c' }] }
  ]
  const request = vi.fn(async () => Response.json(results.shift()))
  vi.stubGlobal('fetch', request)
  const choices = await discoverAccounts('code')
  expect(choices.map(c => c.asset.phone.id)).toEqual(['a', 'b', 'c'])
  expect(request).toHaveBeenCalledTimes(4)
  const phones = choices.map(c => c.asset.phone)
  expect(() => selectPhone(phones)).toThrow()
  expect(selectPhone(phones, 'b').id).toBe('b')
  expect(() => selectPhone(phones, 'unknown')).toThrow()
})
it('requires confirmation of webhook subscription', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ success: false }))
  await expect(subscribeToWebhooks('1', 'token')).rejects.toThrow()
})
