import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  dailyBrief,
  getActivity,
  markRead,
  rankAgents,
  targetAgent,
  type Notice
} from './dashboard.ts'

const now = new Date(2026, 11, 26, 8, 30)
const notice: Notice = {
  tenantId: 'studio',
  id: '019340aa-abcd-7def-8910-abcdef000001',
  agentId: 'sales',
  conversationId: 'chat',
  read: false,
  createdAt: now.toISOString(),
  event: 'handoff'
}
const agents = [{ id: 'sales', name: 'Sales', totalResponseCount: 34 }]

test('daily brief uses local midnight and counts handoffs separately from transfers', () => {
  const midnight = new Date(2026, 11, 26).toISOString()
  const yesterday = new Date(2026, 11, 25, 23, 59).toISOString()
  const result = dailyBrief(
    [
      notice,
      { ...notice, createdAt: yesterday },
      { ...notice, event: 'agent_handoff' },
      { ...notice, event: 'completed', createdAt: midnight }
    ],
    [{ createdAt: midnight }, { createdAt: yesterday }],
    now
  )
  assert.deepEqual(result, {
    handoffs: 1,
    transfers: 1,
    completed: 1,
    enquiries: 1,
    limited: false
  })
})

test('limits and missing booking data are never presented as complete totals or as zero', () => {
  const result = dailyBrief(Array(50).fill(notice), undefined, now)
  assert.equal(result.limited, true)
  assert.equal(result.enquiries, undefined)
  assert.equal(dailyBrief([], Array(100).fill(notice), now).limited, true)
  assert.equal(dailyBrief([], [], now).limited, false)
})

test('reads and updates only the active workspace and skips read notices', async () => {
  const rows = [
    notice,
    { ...notice, tenantId: 'foreign' },
    { ...notice, read: true }
  ]
  const calls: string[] = []
  const api = async <T>(path: string, init?: RequestInit) => {
    calls.push(path)
    if (init?.method === 'PATCH')
      assert.deepEqual(JSON.parse(String(init.body)), { ids: [notice.id] })
    return { notifications: rows } as T
  }
  assert.deepEqual(await getActivity(api, 'studio', true), [notice])
  await markRead(api, 'studio', rows)
  await markRead(api, 'foreign', [notice])
  assert.deepEqual(calls, [
    '/api/notifications?tenant_id=studio&limit=50&unread=true',
    '/api/notifications?tenant_id=studio'
  ])
})

test('activity links require a known workspace agent and a safe conversation id', () => {
  assert.equal(targetAgent(agents, notice)?.name, 'Sales')
  assert.equal(targetAgent(agents, { ...notice, agentId: 'other' }), undefined)
  assert.equal(
    targetAgent(agents, { ...notice, conversationId: '../wrong' }),
    undefined
  )
  assert.equal(
    targetAgent(agents, { ...notice, conversationId: '' }),
    undefined
  )
})

test('monthly usage ranking does not mix lifetime totals or reorder the directory', () => {
  const entries = [...agents, { id: 'ops', name: 'Ops', totalResponseCount: 8 }]
  assert.deepEqual(
    rankAgents(entries, { ops: 4, unknown: 8 }).map(a => [a.id, a.count]),
    [
      ['ops', 4],
      ['sales', 0]
    ]
  )
  assert.equal(entries[0].id, 'sales')
  assert.equal(rankAgents(entries, undefined)[0].count, 34)
})
