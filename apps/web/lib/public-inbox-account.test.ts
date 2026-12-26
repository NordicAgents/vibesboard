import { expect, it } from 'vitest'
import { publicInboxAccount } from './public-inbox-account'

it('keeps inbox assignments visible without exposing channel credentials', () => {
  const account = {
    id: 'account',
    assignedAgentId: 'agent',
    accessToken: 'access-token',
    metaAppSecret: 'app-secret',
    webhookVerifyToken: 'webhook-secret'
  }
  expect(publicInboxAccount(account)).toEqual({
    id: 'account',
    assignedAgentId: 'agent'
  })
  expect(account.accessToken).toBe('access-token')
})
