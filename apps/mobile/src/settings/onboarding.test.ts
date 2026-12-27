import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  connectionServices,
  connectChannel,
  invitationToken,
  registration,
  workspacePath,
  channelPayload,
  browserLink
} from './onboarding.ts'
const server = 'https://workspace.test'
test('registration trims profile information and preserves the password verbatim', () => {
  assert.deepEqual(registration(' Alex ', ' a@example.org ', ' abcdef '), {
    name: 'Alex',
    email: 'a@example.org',
    password: ' abcdef ',
    callbackURL: '/sign-in'
  })
  assert.throws(() => registration(' ', 'a@example.org', 'password'))
  assert.throws(() => registration('Alex', 'a@example.org', 'short'))
})
test('invitations only accept an opaque code or a link on the active server', () => {
  const id = 'aBcdEF12_345-6789'
  assert.equal(invitationToken(id, server), id)
  assert.equal(invitationToken(server + '/invite/' + id, server), id)
  for (const link of [
    'https://other.test/invite/' + id,
    server + '/api/' + id,
    server + '/invite/../../api',
    '../foo',
    'https://guest@workspace.test/invite/' + id
  ])
    assert.throws(() => invitationToken(link, server))
})
test('providers explicitly select a workspace and never add tokens to browser links', () => {
  assert.equal(
    workspacePath('/api/tenants/llm-configs', 'w 1'),
    '/api/tenants/llm-configs?tenant_id=w%201'
  )
  assert.throws(() => workspacePath('/api/data/connections', ''))
  assert.throws(() => workspacePath('/api/tenants?tenant_id=wrong', 'a'))
  const url = new URL(browserLink(server, 'calendar', 'w', 'u'))
  assert.equal(url.origin, server)
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    service: 'calendar',
    workspace: 'w',
    account: 'u'
  })
})
test('switching away from BYOA drops unneeded app secrets and distinguishes Meta identifiers', () => {
  const fields = {
    account: '124',
    accessToken: ' key ',
    metaAppId: '25',
    metaAppSecret: 'secret',
    webhookVerifyToken: 'verify'
  }
  assert.deepEqual(channelPayload('whatsapp', false, fields), {
    accessToken: 'key',
    wabaId: '124'
  })
  assert.deepEqual(channelPayload('instagram', true, fields), {
    accessToken: 'key',
    pageId: '124',
    metaAppId: '25',
    metaAppSecret: 'secret',
    webhookVerifyToken: 'verify'
  })
  assert.throws(() =>
    channelPayload('instagram', false, { ...fields, account: 'x' })
  )
})

test('workspace members see agent tools and only administrators see connections', () => {
  assert.deepEqual(
    connectionServices('MEMBER').map(([id]) => id),
    ['creator', 'agents']
  )
  assert.equal(
    connectionServices('TENANT_ADMIN').some(([id]) => id === 'calendar'),
    true
  )
  assert.equal(
    connectionServices('TENANT_ADMIN').some(([id]) => id === 'admin'),
    false
  )
  assert.equal(
    connectionServices('SUPER_ADMIN').some(([id]) => id === 'admin'),
    true
  )
})

test('channel setup posts credentials only in the body for the selected workspace', async () => {
  const calls: string[] = []
  for (const byoa of [false, true]) {
    await connectChannel(
      async <T>(path: string, options?: RequestInit) => {
        calls.push(path)
        assert.equal(options?.method, 'POST')
        const data = JSON.parse(String(options?.body))
        assert.equal(data.accessToken, 'private')
        assert.equal(data.metaAppSecret, byoa ? 'secret' : undefined)
        return {} as T
      },
      'w',
      'instagram',
      byoa,
      {
        account: '123',
        accessToken: 'private',
        metaAppId: '10',
        metaAppSecret: 'secret',
        webhookVerifyToken: 'verify'
      }
    )
  }
  assert.deepEqual(calls, [
    '/api/instagram-inbox/auth/api-key?tenant_id=w',
    '/api/instagram-inbox/auth/byoa?tenant_id=w'
  ])
})
