import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  InstagramInboxConversationDocument,
  WhatsAppInboxConversationDocument
} from '@vibesboard/contracts'

import {
  agentContext,
  fetchAccounts,
  fetchConversations,
  fetchThread,
  formatRelativeTime,
  matchesSource,
  patchConversation,
  resolveSource,
  searchItems,
  sortItems,
  toInboxItem,
  unreadTotal,
  type InboxAccount
} from './inbox-data'

const whatsapp: InboxAccount = {
  key: 'whatsapp:acc-1',
  id: 'acc-1',
  channel: 'whatsapp',
  label: 'Acme Support',
  detail: '+46 70 000 00 00',
  active: true,
  defaultAgentId: null
}
const instagram: InboxAccount = {
  key: 'instagram:acc-1',
  id: 'acc-1',
  channel: 'instagram',
  label: '@acme',
  detail: 'Acme page',
  active: true,
  defaultAgentId: 'agent-default'
}

function whatsappDoc(
  overrides: Partial<WhatsAppInboxConversationDocument> = {}
): WhatsAppInboxConversationDocument {
  return {
    id: 'row',
    accountId: 'acc-1',
    contactPhone: '46701234567',
    contactProfileName: 'Ana',
    lastMessageAt: '2026-01-01T10:00:00.000Z',
    lastMessagePreview: 'Where is my order?',
    unreadCount: 0,
    status: 'open',
    windowExpiresAt: '2026-01-02T10:00:00.000Z',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    ...overrides
  }
}

function instagramDoc(
  overrides: Partial<InstagramInboxConversationDocument> = {}
): InstagramInboxConversationDocument {
  const { contactPhone, contactProfileName, ...shared } = whatsappDoc()
  return {
    ...shared,
    contactIgsid: '46701234567',
    contactUsername: 'bo.b',
    contactName: 'Bo Berg',
    ...overrides
  }
}

function respond(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body }
}

const signal = new AbortController().signal

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('toInboxItem', () => {
  it('keeps keys distinct when account and contact ids collide', () => {
    const a = toInboxItem(whatsapp, whatsappDoc())
    const b = toInboxItem(instagram, instagramDoc())
    const c = toInboxItem(
      { ...whatsapp, id: 'acc-2', key: 'whatsapp:acc-2' },
      whatsappDoc()
    )

    expect(new Set([a.key, b.key, c.key]).size).toBe(3)
    expect(a.key).toBe('whatsapp:acc-1:46701234567')
  })

  it('names contacts the way each channel does', () => {
    expect(toInboxItem(whatsapp, whatsappDoc()).name).toBe('Ana')
    expect(
      toInboxItem(whatsapp, whatsappDoc({ contactProfileName: undefined })).name
    ).toBe('+46701234567')
    expect(toInboxItem(instagram, instagramDoc()).name).toBe('@bo.b')
    expect(
      toInboxItem(instagram, instagramDoc({ contactUsername: undefined })).name
    ).toBe('Bo Berg')
  })
})

describe('sortItems', () => {
  it('orders newest first, breaks ties by key and puts bad dates last', () => {
    const older = toInboxItem(whatsapp, whatsappDoc({ contactPhone: '1' }))
    const newer = toInboxItem(
      instagram,
      instagramDoc({ lastMessageAt: '2026-01-02T10:00:00.000Z' })
    )
    const tie = toInboxItem(whatsapp, whatsappDoc({ contactPhone: '2' }))
    const broken = toInboxItem(
      whatsapp,
      whatsappDoc({ contactPhone: '3', lastMessageAt: 'nope' })
    )

    expect(sortItems([broken, tie, older, newer])).toEqual([
      newer,
      older,
      tie,
      broken
    ])
  })
})

describe('filters', () => {
  const ana = toInboxItem(whatsapp, whatsappDoc({ unreadCount: 2 }))
  const bo = toInboxItem(
    instagram,
    instagramDoc({ contactIgsid: '999', unreadCount: 3 })
  )

  it('matches every source, one channel, or one account', () => {
    expect(matchesSource(ana, 'all')).toBe(true)
    expect(matchesSource(ana, 'whatsapp')).toBe(true)
    expect(matchesSource(ana, 'instagram')).toBe(false)
    expect(matchesSource(ana, 'whatsapp:acc-1')).toBe(true)
    expect(matchesSource(bo, 'whatsapp:acc-1')).toBe(false)
  })

  it('searches names, formatted phone numbers, previews and accounts', () => {
    expect(searchItems([ana, bo], '  ANA ')).toEqual([ana])
    expect(searchItems([ana, bo], '+46 70-123')).toEqual([ana])
    expect(searchItems([ana, bo], 'berg')).toEqual([bo])
    expect(searchItems([ana, bo], 'acme support')).toEqual([ana])
    expect(searchItems([ana, bo], 'order')).toEqual([ana, bo])
    expect(searchItems([ana, bo], '+')).toEqual([])
    expect(searchItems([ana, bo], ' ')).toEqual([ana, bo])
  })

  it('adds up unread messages', () => {
    expect(unreadTotal([ana, bo])).toBe(5)
  })
})

describe('resolveSource', () => {
  const accounts = [whatsapp, instagram]

  it('uses the requested account on the requested channel', () => {
    expect(
      resolveSource(accounts, null, { channel: 'instagram', account: 'acc-1' })
    ).toBe('instagram:acc-1')
  })

  it('falls back to the channel, then to everything', () => {
    expect(
      resolveSource(accounts, null, { channel: 'instagram', account: 'gone' })
    ).toBe('instagram')
    expect(resolveSource([whatsapp], null, { channel: 'instagram' })).toBe(
      'all'
    )
  })

  it('prefers the user choice until that account disappears', () => {
    expect(
      resolveSource(accounts, 'whatsapp:acc-1', { channel: 'instagram' })
    ).toBe('whatsapp:acc-1')
    expect(resolveSource(accounts, 'all', { channel: 'instagram' })).toBe('all')
    expect(resolveSource([instagram], 'whatsapp:acc-1', {})).toBe('all')
  })
})

describe('agentContext', () => {
  it('reports who answers', () => {
    const manual = toInboxItem(whatsapp, whatsappDoc())
    const inherited = toInboxItem(instagram, instagramDoc())
    const override = toInboxItem(
      whatsapp,
      whatsappDoc({ assignedAgentId: 'agent-own' })
    )
    const paused = toInboxItem(instagram, instagramDoc({ agentPaused: true }))
    const handedOff = toInboxItem(
      instagram,
      instagramDoc({ agentPaused: true, agentHandedOff: true })
    )

    expect(agentContext(manual)).toEqual({ mode: 'manual', agentId: null })
    expect(agentContext(inherited)).toEqual({
      mode: 'active',
      agentId: 'agent-default'
    })
    expect(agentContext(override).agentId).toBe('agent-own')
    expect(agentContext(paused).mode).toBe('paused')
    expect(agentContext(handedOff).mode).toBe('handed-off')
  })
})

describe('formatRelativeTime', () => {
  const now = Date.parse('2026-01-01T12:00:00.000Z')

  it('formats recent times and tolerates bad input', () => {
    expect(formatRelativeTime('2026-01-01T11:59:50.000Z', now)).toBe('now')
    expect(formatRelativeTime('2026-01-01T11:55:00.000Z', now)).toBe('5m')
    expect(formatRelativeTime('2026-01-01T09:00:00.000Z', now)).toBe('3h')
    expect(formatRelativeTime('2025-12-30T12:00:00.000Z', now)).toBe('2d')
    expect(formatRelativeTime('nope', now)).toBe('')
  })
})

describe('requests', () => {
  it('treats the account agent as off when auto reply is off', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        respond([
          {
            id: 'acc-1',
            businessName: 'Acme',
            displayPhoneNumber: '+46',
            status: 'active',
            assignedAgentId: 'agent',
            agentAutoReply: false
          },
          {
            id: 'acc-2',
            businessName: '',
            displayPhoneNumber: '+47',
            status: 'expired',
            assignedAgentId: 'agent'
          }
        ])
      )
    )

    expect(await fetchAccounts('tenant', 'whatsapp', signal)).toEqual([
      expect.objectContaining({
        key: 'whatsapp:acc-1',
        label: '+46',
        active: true,
        defaultAgentId: null
      }),
      expect.objectContaining({
        label: '+47',
        active: false,
        defaultAgentId: 'agent'
      })
    ])
  })

  it('filters by status on the server, where the 100 row limit applies', async () => {
    const fetchMock = vi.fn(async (_url: string) => respond([]))
    vi.stubGlobal('fetch', fetchMock)

    await fetchConversations('tenant', whatsapp, 'resolved', signal)
    await fetchConversations('tenant', instagram, 'all', signal)

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/tenants/tenant/whatsapp-inbox/accounts/acc-1/conversations?status=resolved',
      '/api/tenants/tenant/instagram-inbox/accounts/acc-1/conversations'
    ])
  })

  it('loads the conversation together with its messages', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        respond(
          url.includes('/messages') ? [{ id: 'm1' }] : whatsappDoc({ id: 'x' })
        )
      )
    )

    const thread = await fetchThread('tenant', whatsapp, '46701234567', signal)

    expect(thread.item.key).toBe('whatsapp:acc-1:46701234567')
    expect(thread.messages).toEqual([{ id: 'm1' }])
  })

  it('explains client errors and hides server internals', async () => {
    const item = toInboxItem(whatsapp, whatsappDoc())
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => respond({ error: 'Invalid update' }, 400))
    )
    await expect(
      patchConversation('tenant', item, { status: 'resolved' })
    ).rejects.toThrow('Invalid update')

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => respond({ error: 'select * from secrets' }, 500))
    )
    await expect(
      patchConversation('tenant', item, { status: 'resolved' })
    ).rejects.toThrow('Something went wrong on our side.')
  })

  it('rejects a response that is not a list', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => respond({ unexpected: true }))
    )
    await expect(fetchAccounts('tenant', 'whatsapp', signal)).rejects.toThrow(
      'unexpected response'
    )
  })
})
it('uses the Page name for an Instagram account missing its username', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      respond([{ id: 'ig', pageName: 'Team', status: 'active' }])
    )
  )
  expect((await fetchAccounts('tenant', 'instagram', signal))[0].label).toBe(
    'Team'
  )
})
