import test from 'node:test'
import assert from 'node:assert/strict'
import { createApi, serverOrigin, validTarget, pollLogin } from './api.ts'

test('normalize explicit secure origins and refuse user info, insecure connections, queries and paths', () => {
  assert.equal(
    serverOrigin(' https://EXAMPLE.org:8443/ '),
    'https://example.org:8443'
  )
  for (const host of [
    'https://a@b.org',
    'http://example.com',
    'https://a.org/path',
    'https://x?y',
    'file:///tmp/foo',
    'javascript:alert(1)',
    ''
  ])
    assert.throws(() => serverOrigin(host))
})
test('authorization only travels to the selected server, never follows redirects or browser cookies', async () => {
  const calls: string[] = []
  const api = createApi(
    'https://example.org',
    'session',
    () => {},
    async (url, init) => {
      calls.push(String(url))
      assert.equal(
        new Headers(init?.headers).get('authorization'),
        'Bearer session'
      )
      assert.equal(init?.credentials, 'omit')
      assert.equal(init?.redirect, 'error')
      return Response.json({ ok: true })
    }
  )
  for (const url of [
    '//evil.test',
    'https://evil.test/api',
    '/api/../../oops',
    '/api/..\\oops',
    '/landing'
  ])
    await assert.rejects(api(url))
  assert.deepEqual(await api('/api/agents'), { ok: true })
  assert.deepEqual(calls, ['https://example.org/api/agents'])
})
test('expire only on unauthorized and retain server messages', async () => {
  let expired = 0
  for (const status of [401, 403]) {
    const api = createApi(
      'https://example.org',
      'key',
      () => {
        expired++
      },
      async () => Response.json({ error: 'Access denied' }, { status })
    )
    await assert.rejects(api('/api/agents'), /Access denied/)
  }
  assert.equal(expired, 1)
})
test('raw streaming and bodyless responses', async () => {
  const api = createApi(
    'https://example.org',
    'key',
    () => {},
    async () => new Response(null, { status: 204 })
  )
  assert.equal(await api('/api/x'), undefined)
  assert.equal((await api<Response>('/api/x', {}, 'raw')).status, 204)
})
test('notification must reference a workspace of the current user and server', () => {
  const payload = {
    tenantId: 'w',
    userId: 'u',
    server: 'https://example.org',
    agentId: 'a',
    conversationId: 'c'
  }
  const session = { user: { id: 'u' }, server: 'https://example.org' }
  assert.deepEqual(validTarget(payload, session, [{ id: 'w' }]), {
    tenantId: 'w',
    agentId: 'a',
    conversationId: 'c'
  })
  for (const change of [
    { tenantId: 'foreign' },
    { server: 'https://other' },
    { userId: 'other' },
    { agentId: '../evil' },
    { conversationId: undefined }
  ])
    assert.equal(
      validTarget({ ...payload, ...change }, session, [{ id: 'w' }]),
      null
    )
})
test('browser sign-in only retries a pending device grant and handles cancellation', async () => {
  let n = 0
  const grant = { device_code: 'secret', interval: 1, expires_in: 30 }
  const token = await pollLogin(
    grant,
    async () =>
      ++n === 1 ? { error: 'authorization_pending' } : { access_token: 'ok' },
    async () => {}
  )
  assert.equal(token, 'ok')
  await assert.rejects(
    pollLogin(
      grant,
      async () => ({ error: 'access_denied' }),
      async () => {}
    ),
    /denied/
  )
})

test('an expired Google Calendar token does not sign out a valid Vibesboard user', async () => {
  let expired = false
  const api = createApi(
    'https://example.org',
    'key',
    () => {
      expired = true
    },
    async () =>
      Response.json(
        { code: 'TOKEN_EXPIRED', error: 'Reconnect calendar' },
        { status: 401 }
      )
  )
  await assert.rejects(
    api('/api/scheduling/connections/id/calendars'),
    /Reconnect calendar/
  )
  assert.equal(expired, false)
})

test('a chat request remains cancellable after headers arrive', async () => {
  const controller = new AbortController()
  const api = createApi(
    'https://example.org',
    'key',
    () => {},
    async (_, init) =>
      new Response(
        new ReadableStream({
          start(stream) {
            init.signal?.addEventListener('abort', () =>
              stream.error(new Error('Chat cancelled'))
            )
            setTimeout(() => {
              controller.abort()
              if (!init.signal?.aborted) stream.close()
            }, 1)
          }
        })
      )
  )
  await assert.rejects(
    api<Response>('/api/chat', { signal: controller.signal }, 'raw').then(r =>
      r.text()
    ),
    /Chat cancelled/
  )
})

test('a chat response preserves the session headers and complete text', async () => {
  const api = createApi(
    'https://example.org',
    'key',
    () => {},
    async () =>
      new Response('hello', { headers: { 'X-Conversation-Id': 'chat-id' } })
  )
  const reply = await api<Response>('/api/chat', {}, 'raw')
  assert.equal(reply.headers.get('x-conversation-id'), 'chat-id')
  assert.equal(await reply.text(), 'hello')
})

test('browser login stops after a background pause outlasts the grant', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  let calls = 0
  await assert.rejects(
    pollLogin(
      { device_code: 'code', interval: 2, expires_in: 30 },
      async () => {
        calls++
        return { access_token: 'late' }
      },
      async () => t.mock.timers.tick(31000)
    ),
    /expired/
  )
  assert.equal(calls, 0)
})

test('browser login respects provider backoff and cancellation', async () => {
  const delays: number[] = []
  await assert.rejects(
    pollLogin(
      { device_code: 'code', interval: 2, expires_in: 60 },
      async () => ({ error: 'slow_down' }),
      async delay => {
        delays.push(delay)
        if (delays.length === 2) throw new Error('cancelled')
      }
    ),
    /cancelled/
  )
  assert.deepEqual(delays, [2000, 7000])
})
