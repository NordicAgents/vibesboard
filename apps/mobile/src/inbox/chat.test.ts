import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sendTurn } from './chat.ts'

test('test chat posts to private agent endpoint and preserves server session and handoff', async () => {
  const bodies: unknown[] = []
  const api = async <T>(
    path: string,
    init?: RequestInit,
    format?: 'raw' | 'bytes'
  ) => {
    assert.equal(path, '/api/agents/agent/chat')
    assert.equal(format, 'raw')
    assert.equal(init?.method, 'POST')
    bodies.push(JSON.parse(String(init?.body)))
    const message =
      bodies.length === 1
        ? 'Welcome<!--AGENT_HANDOFF:{"targetAgentId":"sales"}-->'
        : 'Thanks<!--CHAT_COMPLETE:{"chatComplete":true}-->'
    return new Response(message, {
      headers: { 'x-conversation-id': 'session' }
    }) as T
  }
  const first = await sendTurn(api, 'agent', { messages: [] }, ' hi ')
  const second = await sendTurn(api, 'agent', first, 'price?')
  assert.deepEqual(bodies, [
    { messages: [{ role: 'user', content: 'hi' }] },
    {
      messages: [
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: 'Welcome' },
        { role: 'user', content: 'price?' }
      ],
      conversationId: 'session',
      handoffAgentId: 'sales'
    }
  ])
  assert.equal(second.complete, true)
  assert.equal(second.messages.length, 4)
  await assert.rejects(sendTurn(api, 'agent', second, 'another'))
  assert.equal(bodies.length, 2)
})

test('test chat validates input and does not start an unrelated thread on missing header', async () => {
  const noHeader = async <T>() => new Response('hello') as T
  await assert.rejects(
    sendTurn(noHeader, 'x', { messages: [] }, '  '),
    /length/
  )
  await assert.rejects(
    sendTurn(noHeader, 'x', { messages: [] }, 'a'.repeat(2001)),
    /length/
  )
  await assert.rejects(
    sendTurn(noHeader, 'x', { messages: [] }, 'hi'),
    /session/
  )
})
