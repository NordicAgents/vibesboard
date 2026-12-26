import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  activeAccounts,
  accountsPath,
  channelThread,
  coreThread,
  detailPath,
  readChatResult,
  reply,
  toggleBot,
  messagesPath,
  loadDetail,
  mergeHistory,
  requestDraft,
  accountUpdate,
  listThreads,
  type Source,
  type ChannelConversation,
  type CoreConversation
} from './model.ts'

const wa = {
  kind: 'whatsapp',
  id: 'account',
  name: 'Support',
  agentId: 'agent'
} as const
const ig = { ...wa, kind: 'instagram' } as const
const agent = { kind: 'agent', id: 'agent', name: 'Bookings' } as const
const row: ChannelConversation = {
  accountId: wa.id,
  contactPhone: '+123',
  contactIgsid: '432',
  contactName: 'Kai',
  windowExpiresAt: '2026-01-01T12:00:00Z',
  lastMessageAt: '2026-01-01T00:00:00Z',
  lastMessagePreview: 'Hello',
  status: 'open',
  unreadCount: 2
}
const core: CoreConversation = {
  id: 'conv',
  agentId: agent.id,
  updatedAt: row.lastMessageAt,
  messages: [
    { id: '1', role: 'system', content: 'never show' },
    { id: '2', role: 'user', content: 'What time?' },
    { id: '3', role: 'assistant', content: 'This evening' },
    { id: '4', role: 'data', content: 'never show' }
  ]
}
const now = Date.parse(row.lastMessageAt)

test('account selection is limited to the active workspace and active connections', () => {
  const base = {
    tenantId: 'org',
    id: '1',
    status: 'active',
    instagramUsername: 'a',
    assignedAgentId: 'b'
  }
  const sources = activeAccounts('org', 'instagram', [
    base,
    { ...base, status: 'expired' },
    { ...base, tenantId: 'other' },
    { ...base, id: '2', agentAutoReply: false }
  ])
  assert.deepEqual(sources, [
    { kind: 'instagram', id: '1', name: '@a', agentId: 'b' },
    { kind: 'instagram', id: '2', name: '@a', agentId: undefined }
  ])
})

test('channel detail paths use contact identifiers and encode all URL segments', () => {
  assert.equal(
    accountsPath('org', 'instagram'),
    '/api/tenants/org/instagram-inbox/accounts'
  )
  assert.equal(
    detailPath('org', wa, channelThread(wa, row).id),
    '/api/tenants/org/whatsapp-inbox/accounts/account/conversations/%2B123'
  )
  assert.equal(
    detailPath('org', ig, channelThread(ig, row).id),
    '/api/tenants/org/instagram-inbox/accounts/account/conversations/432'
  )
  assert.equal(
    detailPath('org', agent, 'a?#/'),
    '/api/agents/agent/conversations/a%3F%23%2F'
  )
  for (const unsafe of ['.', '..', ''])
    assert.throws(() => detailPath('org', agent, unsafe))
  assert.equal(
    messagesPath('/thread', row.lastMessageAt),
    '/thread/messages?limit=50&before=2026-01-01T00%3A00%3A00Z'
  )
  assert.throws(() => channelThread(wa, { ...row, accountId: 'other' }))
  assert.throws(() => coreThread(agent, { ...core, agentId: 'other' }))
})

test('takeover, resume and reply windows match the channel API', () => {
  assert.deepEqual(toggleBot(channelThread(wa, row)), { agentPaused: true })
  const t = channelThread(ig, { ...row, agentHandedOff: true })
  assert.deepEqual(toggleBot(t), { agentHandedOff: false, agentPaused: false })
  assert.deepEqual(reply(t, ' hello ', now), {
    suffix: '/messages',
    body: { text: 'hello' }
  })
  assert.throws(() => reply(t, ' ', now))
  assert.throws(() => reply(t, 'a'.repeat(1001), now))
  assert.throws(() => reply(t, 'hello', Date.parse(row.windowExpiresAt)))
  assert.throws(() => reply({ ...t, expiresAt: 'bad' }, 'hello', now))
  assert.deepEqual(
    reply(channelThread(wa, row), 'a'.repeat(4096), now).body.text.length,
    4096
  )
  assert.throws(() => reply(channelThread(wa, row), 'a'.repeat(4097), now))
})

test('only Chatwoot agent conversations support a direct reply and stop/resume', () => {
  const visitor = coreThread(agent, core)
  assert.deepEqual(
    visitor.messages.map(m => m.text),
    ['What time?', 'This evening']
  )
  assert.equal(visitor.preview, 'This evening')
  assert.throws(() => reply(visitor, 'hi'))
  assert.throws(() => toggleBot(visitor))
  const chatwoot = coreThread(agent, { ...core, externalId: 'chatwoot:21:7' })
  assert.deepEqual(toggleBot(chatwoot), { action: 'stop' })
  assert.deepEqual(toggleBot({ ...chatwoot, paused: true }), {
    action: 'resume'
  })
  assert.equal(reply(chatwoot, 'hello').suffix, '/reply')
  assert.throws(() =>
    reply(coreThread(agent, { ...core, externalId: 'chatwoot:invalid' }), 'hi')
  )
})

test('agent handoff notifications can lead to the original channel conversation', () => {
  const inbox = coreThread(agent, {
    ...core,
    externalId: 'inbox:whatsapp:acc:12345'
  })
  assert.deepEqual(inbox.link, {
    kind: 'whatsapp',
    accountId: 'acc',
    contactId: '12345'
  })
  assert.throws(() => reply(inbox, 'hello'))
})

test('service reads the two distinct API envelopes and validates response identity', async () => {
  const source: Source = agent
  const api = async <T>(path: string): Promise<T> => {
    if (path === '/api/agents/agent/conversations')
      return { conversations: [core] } as T
    if (path === '/api/agents/agent/conversations/conv')
      return { conversation: core } as T
    if (path.endsWith('conversations?status=snoozed'))
      return [{ ...row, status: 'snoozed' }] as T
    if (path.endsWith('/messages?limit=50'))
      return [
        {
          id: '5',
          direction: 'inbound',
          type: 'image',
          caption: 'Office',
          timestamp: row.lastMessageAt
        }
      ] as T
    return row as T
  }
  assert.equal((await listThreads(api, 'org', source, 'all'))[0].id, 'conv')
  assert.equal(
    (await listThreads(api, 'org', ig, 'snoozed'))[0].status,
    'snoozed'
  )
  assert.equal(
    (await loadDetail(api, 'org', source, 'conv')).messages.length,
    2
  )
  assert.equal(
    (await loadDetail(api, 'org', wa, '+123')).messages[0].text,
    'Office'
  )
  await assert.rejects(loadDetail(api, 'org', wa, 'wrong-contact'))
})

test('test chat interprets server completion and handoff metadata without rendering it', () => {
  assert.deepEqual(
    readChatResult(
      'Hi\n<!--AGENT_HANDOFF:{"targetAgentId":"sales"}-->\n<!--CHAT_COMPLETE:{"chatComplete":false}-->'
    ),
    {
      text: 'Hi',
      complete: false,
      handoffAgentId: 'sales'
    }
  )
  assert.deepEqual(
    readChatResult('Done<!--CHAT_COMPLETE:{"chatComplete":true}-->'),
    {
      text: 'Done',
      complete: true,
      handoffAgentId: undefined
    }
  )
  assert.equal(readChatResult('Hi<!--CHAT_COMPLETE:broken-->').text, 'Hi')
})

test('older pages and refreshes preserve chronological order and update delivery state', () => {
  const one = {
    id: '1',
    text: 'a',
    timestamp: '2026-03-01T10:00Z',
    outgoing: true,
    status: 'sent'
  }
  const two = { ...one, id: '2', timestamp: '2026-03-01T10:01Z' }
  const later = { ...one, id: '3', timestamp: '2026-03-01T10:03Z' }
  const update = { ...two, status: 'delivered' }
  assert.deepEqual(mergeHistory([two], [one, update, later]), [
    one,
    update,
    later
  ])
  assert.deepEqual(mergeHistory([one, two], [update, later]), [
    one,
    update,
    later
  ])
})

test('AI drafts are scoped to a known agent conversation and never call a send endpoint', async () => {
  const calls: string[] = []
  const api = async <T>(
    path: string,
    init?: RequestInit,
    format?: 'raw' | 'bytes'
  ) => {
    assert.equal(format, 'raw')
    calls.push(path)
    const body = JSON.parse(String(init?.body))
    assert.equal(body.contextConversationId, 'chat')
    return new Response(' Hello, how can I help? ') as T
  }
  const thread = channelThread(wa, { ...row, agentConversationId: 'chat' })
  assert.equal(await requestDraft(api, thread), 'Hello, how can I help?')
  await assert.rejects(requestDraft(api, channelThread(wa, row)))
  assert.deepEqual(calls, ['/api/agents/agent/conversations/ask'])
})

test('account changes explicitly enable and disable auto reply without altering other account fields', () => {
  assert.deepEqual(accountUpdate('agent'), {
    assignedAgentId: 'agent',
    agentAutoReply: true
  })
  assert.deepEqual(accountUpdate(null), {
    assignedAgentId: null,
    agentAutoReply: false
  })
})
