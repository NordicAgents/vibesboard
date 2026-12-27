import type { Api } from '../api'

export type Channel = 'instagram' | 'whatsapp'
export type Agent = { id: string; name: string }
export type Account = Agent & { kind: Channel; agentId?: string }
export type Source = Account | (Agent & { kind: 'agent' })
export type Status = 'open' | 'resolved' | 'snoozed'
export type Filter = Status | 'all' | 'handoff'

export interface ConnectedAccount {
  tenantId: string
  id: string
  status: string
  assignedAgentId?: string | null
  agentAutoReply?: boolean
  instagramUsername?: string
  pageName?: string
  businessName?: string
  displayPhoneNumber?: string
}

export interface ChannelConversation {
  accountId: string
  contactPhone?: string
  contactIgsid?: string
  contactProfileName?: string
  contactName?: string
  contactUsername?: string
  lastMessageAt: string
  lastMessagePreview: string
  unreadCount: number
  assignedAgentId?: string | null
  agentPaused?: boolean
  agentHandedOff?: boolean
  agentConversationId?: string | null
  status: Status
  windowExpiresAt: string
}

interface ChannelMessage {
  id: string
  type: string
  timestamp: string
  direction: 'inbound' | 'outbound'
  text?: string
  caption?: string
  hasMedia?: boolean
  status?: string
  sentByAgentName?: string
}

export interface CoreConversation {
  id: string
  agentId: string
  externalId?: string | null
  summary?: string | null
  closedAt?: string | null
  handedOff?: boolean
  updatedAt: string
  messages: { id: string; role: string; content: string; createdAt?: string }[]
}

export type Bubble = {
  id: string
  text: string
  outgoing: boolean
  timestamp?: string
  sender?: string
  attachment?: string
  status?: string
}

export interface Thread {
  id: string
  kind: Channel | 'chatwoot' | 'visitor'
  title: string
  preview: string
  updated: string
  status: Status
  unread: number
  paused: boolean
  hasBot: boolean
  messages: Bubble[]
  expiresAt?: string
  summary?: string | null
  context?: { agentId: string; conversationId: string }
  link?: { kind: Channel; accountId: string; contactId: string }
}

export const labels = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  agent: 'Agents',
  chatwoot: 'Chatwoot',
  visitor: 'Conversation'
}

export function activeAccounts(
  tenantId: string,
  kind: Channel,
  rows: ConnectedAccount[]
): Account[] {
  return rows
    .filter(a => a.tenantId === tenantId && a.status === 'active')
    .map(a => ({
      kind,
      id: a.id,
      name:
        kind === 'instagram'
          ? a.instagramUsername
            ? '@' + a.instagramUsername
            : a.pageName || a.id
          : [a.businessName, a.displayPhoneNumber]
              .filter(Boolean)
              .join(' · ') || a.id,
      agentId:
        a.agentAutoReply === false
          ? undefined
          : (a.assignedAgentId ?? undefined)
    }))
}

function segment(value: string) {
  if (!value || value === '.' || value === '..')
    throw new Error('Missing or invalid identifier.')
  return encodeURIComponent(value)
}

export function accountsPath(tenantId: string, channel: Channel) {
  return '/api/tenants/' + segment(tenantId) + '/' + channel + '-inbox/accounts'
}

export function agentPath(id: string) {
  return '/api/agents/' + segment(id)
}

function listPath(tenantId: string, source: Source) {
  const root =
    source.kind === 'agent'
      ? agentPath(source.id)
      : accountsPath(tenantId, source.kind) + '/' + segment(source.id)
  return root + '/conversations'
}

export function detailPath(tenantId: string, source: Source, id: string) {
  return listPath(tenantId, source) + '/' + segment(id)
}

export const pageSize = 50
export function messagesPath(path: string, before?: string) {
  return (
    path +
    '/messages?limit=' +
    pageSize +
    (before ? '&before=' + encodeURIComponent(before) : '')
  )
}

export function channelThread(
  source: Account,
  row: ChannelConversation
): Thread {
  const id = source.kind === 'whatsapp' ? row.contactPhone : row.contactIgsid
  if (!id || row.accountId !== source.id)
    throw new Error('Unexpected conversation.')
  const agentId = row.assignedAgentId || source.agentId
  return {
    id,
    kind: source.kind,
    title:
      row.contactProfileName ||
      row.contactName ||
      (row.contactUsername && '@' + row.contactUsername) ||
      id,
    preview: row.lastMessagePreview,
    updated: row.lastMessageAt,
    status: row.status,
    unread: row.unreadCount,
    paused: !!(row.agentHandedOff || row.agentPaused),
    hasBot: !!agentId,
    context:
      agentId && row.agentConversationId
        ? { agentId, conversationId: row.agentConversationId }
        : undefined,
    expiresAt: row.windowExpiresAt,
    messages: []
  }
}

export function coreThread(source: Agent, row: CoreConversation): Thread {
  if (row.agentId !== source.id) throw new Error('Unexpected agent.')
  const messages = row.messages
    .filter(m => ['user', 'assistant'].includes(m.role))
    .map(m => ({
      id: m.id,
      outgoing: m.role === 'assistant',
      timestamp: m.createdAt,
      text: m.content
    }))
  const chatwoot = /^chatwoot:\d+:(\d+)$/.exec(row.externalId ?? '')
  const channel =
    /^inbox:(whatsapp|instagram):([a-zA-Z0-9_-]+):([+a-zA-Z0-9_-]+)$/.exec(
      row.externalId ?? ''
    )
  const link = channel
    ? {
        kind: channel[1] as Channel,
        accountId: channel[2],
        contactId: channel[3]
      }
    : undefined
  const title = chatwoot
    ? 'Chatwoot #' + chatwoot[1]
    : link
      ? labels[link.kind] + ' · ' + link.contactId
      : messages.find(m => !m.outgoing)?.text || 'Conversation'
  return {
    id: row.id,
    kind: chatwoot ? 'chatwoot' : 'visitor',
    title,
    preview: row.summary || messages.at(-1)?.text || '',
    updated: row.updatedAt,
    status: row.closedAt ? 'resolved' : 'open',
    unread: 0,
    paused: !!row.handedOff,
    hasBot: !!chatwoot,
    summary: row.summary,
    messages,
    link,
    context: chatwoot
      ? { agentId: source.id, conversationId: row.id }
      : undefined
  }
}

export async function listThreads(
  api: Api,
  tenantId: string,
  source: Source,
  filter: Filter
) {
  const path = listPath(tenantId, source)
  let items: Thread[]
  if (source.kind === 'agent') {
    const { conversations } = await api<{ conversations: CoreConversation[] }>(
      path
    )
    items = conversations.map(row => ({
      ...coreThread(source, row),
      messages: []
    }))
  } else {
    const query =
      filter === 'all' || filter === 'handoff' ? '' : '?status=' + filter
    const rows = await api<ChannelConversation[]>(path + query)
    items = rows.map(row => channelThread(source, row))
  }
  return items.filter(
    t =>
      filter === 'all' ||
      (filter === 'handoff' ? t.paused : t.status === filter)
  )
}

export async function loadMessages(
  api: Api,
  path: string,
  before?: string
): Promise<Bubble[]> {
  const rows = await api<ChannelMessage[]>(messagesPath(path, before))
  return rows.map(m => ({
    id: m.id,
    text: m.text || m.caption || '[' + m.type.replace(/_/g, ' ') + ']',
    outgoing: m.direction === 'outbound',
    sender: m.sentByAgentName,
    attachment: m.hasMedia ? m.type : undefined,
    timestamp: m.timestamp,
    status: m.status
  }))
}

export async function loadDetail(
  api: Api,
  tenantId: string,
  source: Source,
  id: string
) {
  const path = detailPath(tenantId, source, id)
  let item: Thread
  if (source.kind === 'agent') {
    const { conversation } = await api<{ conversation: CoreConversation }>(path)
    item = coreThread(source, conversation)
  } else {
    const [row, messages] = await Promise.all([
      api<ChannelConversation>(path),
      loadMessages(api, path)
    ])
    item = { ...channelThread(source, row), messages }
  }
  if (item.id !== id) throw new Error('Unexpected conversation.')
  return item
}

export function toggleBot(t: Thread) {
  if (!t.hasBot || t.kind === 'visitor') throw new Error('No agent connected.')
  if (t.kind === 'chatwoot') return { action: t.paused ? 'resume' : 'stop' }
  return t.paused
    ? { agentPaused: false, agentHandedOff: false }
    : { agentPaused: true }
}

export function canReply(t: Thread, now = Date.now()) {
  if (t.kind === 'chatwoot') return true
  return t.kind !== 'visitor' && Date.parse(t.expiresAt || '') > now
}

export function maxLength(t: Thread) {
  return t.kind === 'instagram' ? 1000 : 4096
}

export function reply(t: Thread, value: string, now = Date.now()) {
  if (!canReply(t, now)) throw new Error('Replies are unavailable.')
  const text = value.trim()
  if (!text || text.length > maxLength(t))
    throw new Error('Check the length of your reply.')
  return {
    suffix: t.kind === 'chatwoot' ? '/reply' : '/messages',
    body: { text }
  }
}

export function readChatResult(body: string) {
  let complete = false
  let handoffAgentId: string | undefined
  const text = body
    .replace(
      /<!--(CHAT_COMPLETE|AGENT_HANDOFF|SUGGESTIONS):([\s\S]*?)-->/g,
      (_, tag: string, json: string) => {
        try {
          const meta = JSON.parse(json)
          if (tag === 'CHAT_COMPLETE') complete = meta?.chatComplete === true
          if (
            tag === 'AGENT_HANDOFF' &&
            typeof meta?.targetAgentId === 'string'
          ) {
            handoffAgentId = meta.targetAgentId
          }
        } catch {
          // Malformed stream metadata is neither rendered nor acted on.
        }
        return ''
      }
    )
    .trim()
  return { text, complete, handoffAgentId }
}

export function accountUpdate(assignedAgentId: string | null) {
  return { assignedAgentId, agentAutoReply: !!assignedAgentId }
}

export function mergeHistory(previous: Bubble[], batch: Bubble[]) {
  const indexed = new Map(previous.map(m => [m.id, m]))
  for (const m of batch) indexed.set(m.id, m)
  return Array.from(indexed.values()).sort(
    (a, b) =>
      (a.timestamp || '').localeCompare(b.timestamp || '') ||
      a.id.localeCompare(b.id)
  )
}

// Use the assistant's existing transcript context. Its response is a private,
// editable draft and remains separate from the customer's message endpoint.
export async function requestDraft(api: Api, thread: Thread) {
  if (!thread.context?.conversationId)
    throw new Error('No linked conversation.')
  const { agentId, conversationId } = thread.context
  const response = await api<Response>(
    agentPath(agentId) + '/conversations/ask',
    {
      method: 'POST',
      body: JSON.stringify({
        question:
          'Write a short customer-facing reply to the latest request, in the customer’s language. Only use known facts. Do not quote private notes. Return just the suggested message, up to ' +
          maxLength(thread) +
          ' characters.',
        contextConversationId: conversationId
      })
    },
    'raw'
  )
  const draft = (await response.text()).trim()
  if (!draft) throw new Error('No draft available for this conversation.')
  return draft
}
