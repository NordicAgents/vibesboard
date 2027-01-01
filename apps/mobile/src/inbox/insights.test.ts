import test from 'node:test'
import assert from 'node:assert/strict'
import { ask, sections } from './insights.ts'
import type { Api } from '../api'

test('questions are scoped to the selected agent and continue the same session', async () => {
  const api: Api = async <T>(
    url: string,
    options?: RequestInit,
    mode?: Parameters<Api>[2]
  ) => {
    assert.equal(url, '/api/agents/agent/conversations/ask')
    assert.equal(mode, 'raw')
    assert.deepEqual(JSON.parse(String(options?.body)), {
      sessionId: 'existing',
      question: 'What are the common requests?'
    })
    return new Response('More weekend appointments.', {
      headers: { 'x-session-id': 'existing' }
    }) as T
  }
  const result = await ask(
    api,
    'agent',
    ' What are the common requests? ',
    'existing'
  )
  assert.equal(result.answer, 'More weekend appointments.')
  await assert.rejects(ask(api, 'agent', '   '), /question/)
})

test('turns valid chart data into accessible values and ignores malformed charts', () => {
  const parts = sections(
    'Top topics\n```chart\n{"title":"Topics","labels":["Booking","Price"],"datasets":[{"label":"Chats","data":[8,3]}]}\n```'
  )
  assert.deepEqual(parts, [
    'Top topics',
    'Topics\nChats\nBooking · 8\nPrice · 3'
  ])
  assert.deepEqual(sections('Summary\n```chart\n{"labels":[]}\n```'), [
    'Summary'
  ])
  assert.deepEqual(sections('```chart\nNo JSON\n```'), [])
})

test('new Ask AI questions use the agent’s visitor chats without a visitor selection', async () => {
  const api: Api = async <T>(url: string, options?: RequestInit) => {
    assert.equal(url, '/api/agents/agent/conversations/ask')
    assert.deepEqual(JSON.parse(String(options?.body)), { question: 'Summarize chats' })
    return new Response('Most questions were about pricing.', {
      headers: { 'x-session-id': 'new-session' }
    }) as T
  }
  assert.equal((await ask(api, 'agent', 'Summarize chats')).sessionId, 'new-session')
})
