import type {
  InboxConversationStatus,
  InstagramInboxAccountDocument,
  InstagramInboxConversationDocument,
  InstagramInboxMessageDocument,
  WhatsAppInboxAccountDocument,
  WhatsAppInboxConversationDocument,
  WhatsAppInboxMessageDocument
} from '@vibesboard/contracts'

export type InboxChannel = 'whatsapp' | 'instagram'
export type StatusFilter = 'all' | InboxConversationStatus

/** `all`, a channel, or an account key such as `whatsapp:<account id>`. */
export type InboxSource = string

export const CHANNEL_LABELS: Record<InboxChannel, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram'
}

/** The conversation routes return at most this many rows per account. */
export const CONVERSATION_LIMIT = 100

export interface InboxAccount {
  key: string
  id: string
  channel: InboxChannel
  label: string
  detail: string
  active: boolean
  needsSetup?: boolean
  /** The agent that answers when a conversation has none of its own. */
  defaultAgentId: string | null
}

interface InboxItemBase {
  /** Unique across channels and accounts. */
  key: string
  account: InboxAccount
  contactId: string
  name: string
  avatarUrl?: string
}

export type InboxItem = InboxItemBase &
  (
    | { channel: 'whatsapp'; conversation: WhatsAppInboxConversationDocument }
    | { channel: 'instagram'; conversation: InstagramInboxConversationDocument }
  )

export type InboxMessage =
  WhatsAppInboxMessageDocument | InstagramInboxMessageDocument

export interface InboxThread {
  item: InboxItem
  messages: InboxMessage[]
}

export type AgentMode = 'manual' | 'active' | 'paused' | 'handed-off'

// ─── View model ──────────────────────────────────────────────────────

export function conversationKey(account: InboxAccount, contactId: string) {
  return `${account.key}:${contactId}`
}

export function toInboxItem(
  account: InboxAccount,
  doc: WhatsAppInboxConversationDocument | InstagramInboxConversationDocument
): InboxItem {
  if (account.channel === 'whatsapp') {
    const conversation = doc as WhatsAppInboxConversationDocument
    const contactId = conversation.contactPhone
    return {
      channel: 'whatsapp',
      key: conversationKey(account, contactId),
      account,
      contactId,
      name: conversation.contactProfileName || `+${contactId}`,
      conversation
    }
  }

  const conversation = doc as InstagramInboxConversationDocument
  const contactId = conversation.contactIgsid
  return {
    channel: 'instagram',
    key: conversationKey(account, contactId),
    account,
    contactId,
    name: conversation.contactUsername
      ? `@${conversation.contactUsername}`
      : conversation.contactName || contactId,
    avatarUrl: conversation.contactProfilePic,
    conversation
  }
}

export function sortItems(items: InboxItem[]): InboxItem[] {
  const time = (item: InboxItem) =>
    Date.parse(item.conversation.lastMessageAt) || 0
  // Ties are broken by key so polling never makes rows swap places.
  return [...items].sort(
    (a, b) => time(b) - time(a) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  )
}

export function matchesSource(item: InboxItem, source: InboxSource): boolean {
  return (
    source === 'all' || item.channel === source || item.account.key === source
  )
}

export function searchItems(items: InboxItem[], query: string): InboxItem[] {
  const text = query.trim().toLowerCase()
  if (!text) return items
  if (text === '+') return []

  // Numbers are stored as digits, but people paste them formatted.
  const digits = /^[\d\s()+.-]+$/.test(text) ? text.replace(/\D/g, '') : ''

  return items.filter(item => {
    const fields = [
      item.name,
      item.conversation.contactName,
      item.conversation.lastMessagePreview,
      item.account.detail,
      item.account.label
    ]
    return (
      fields.some(field => field?.toLowerCase().includes(text)) ||
      (item.channel === 'whatsapp' &&
        digits !== '' &&
        item.contactId.includes(digits))
    )
  })
}

export function unreadTotal(items: InboxItem[]): number {
  return items.reduce((sum, item) => sum + item.conversation.unreadCount, 0)
}

/** The user's choice wins, then the link that opened the inbox. */
export function resolveSource(
  accounts: InboxAccount[],
  chosen: InboxSource | null,
  initial: { channel?: InboxChannel; account?: string }
): InboxSource {
  const exists = (source: InboxSource) =>
    accounts.some(a => a.key === source || a.channel === source)

  if (chosen !== null) return exists(chosen) ? chosen : 'all'

  const account = accounts.find(
    a =>
      a.id === initial.account &&
      (!initial.channel || a.channel === initial.channel)
  )
  if (account) return account.key
  return initial.channel && exists(initial.channel) ? initial.channel : 'all'
}

export function agentContext(item: InboxItem): {
  mode: AgentMode
  agentId: string | null
} {
  const { assignedAgentId, agentHandedOff, agentPaused } = item.conversation
  const agentId = assignedAgentId || item.account.defaultAgentId
  if (agentHandedOff) return { mode: 'handed-off', agentId }
  if (!agentId) return { mode: 'manual', agentId: null }
  return { mode: agentPaused ? 'paused' : 'active', agentId }
}

export function formatRelativeTime(date: string, now = Date.now()): string {
  const time = Date.parse(date)
  if (Number.isNaN(time)) return ''

  const minutes = Math.floor((now - time) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d`
  return new Date(time).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric'
  })
}

// ─── Requests ────────────────────────────────────────────────────────

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

async function request(url: string, init: RequestInit): Promise<unknown> {
  const timeout = AbortSignal.timeout(15000)
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  const res = await fetch(url, { ...init, signal })
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    // A 500 from these routes carries the raw exception text.
    throw new Error(
      res.status < 500 && typeof body?.error === 'string'
        ? body.error
        : 'Something went wrong on our side.'
    )
  }
  return body
}

async function requestList<T>(url: string, signal: AbortSignal): Promise<T[]> {
  const body = await request(url, { signal })
  if (!Array.isArray(body)) {
    throw new Error('The inbox received an unexpected response.')
  }
  return body
}

function accountsPath(tenantId: string, channel: InboxChannel) {
  return `/api/tenants/${encodeURIComponent(tenantId)}/${channel}-inbox/accounts`
}

function conversationsPath(tenantId: string, account: InboxAccount) {
  return `${accountsPath(tenantId, account.channel)}/${encodeURIComponent(account.id)}/conversations`
}

function conversationPath(
  tenantId: string,
  account: InboxAccount,
  contactId: string
) {
  return `${conversationsPath(tenantId, account)}/${encodeURIComponent(contactId)}`
}

export async function fetchAccounts(
  tenantId: string,
  channel: InboxChannel,
  signal: AbortSignal
): Promise<InboxAccount[]> {
  const rows = await requestList<
    WhatsAppInboxAccountDocument | InstagramInboxAccountDocument
  >(accountsPath(tenantId, channel), signal)

  return rows.map(row => {
    const ig = row as InstagramInboxAccountDocument
    const wa = row as WhatsAppInboxAccountDocument
    const [label, detail] =
      channel === 'instagram'
        ? [
            ig.instagramUsername
              ? '@' + ig.instagramUsername
              : ig.pageName || 'Instagram',
            ig.pageName
          ]
        : [
            wa.displayPhoneNumber || wa.businessName || 'WhatsApp',
            wa.businessName
          ]
    return {
      key: `${channel}:${row.id}`,
      id: row.id,
      channel,
      label,
      detail,
      active: row.status === 'active',
      needsSetup: row.webhookSubscribed === false,
      // An account can keep its agent with automatic replies switched off.
      defaultAgentId:
        row.agentAutoReply === false ? null : (row.assignedAgentId ?? null)
    }
  })
}

export async function fetchConversations(
  tenantId: string,
  account: InboxAccount,
  status: StatusFilter,
  signal: AbortSignal
): Promise<InboxItem[]> {
  const query = status === 'all' ? '' : `?status=${status}`
  const docs = await requestList<
    WhatsAppInboxConversationDocument | InstagramInboxConversationDocument
  >(`${conversationsPath(tenantId, account)}${query}`, signal)
  return docs.map(doc => toInboxItem(account, doc))
}

/**
 * The conversation is loaded with its messages because the list may not hold
 * it: resolving one while viewing "Open" removes it there.
 */
export async function fetchThread(
  tenantId: string,
  account: InboxAccount,
  contactId: string,
  signal: AbortSignal
): Promise<InboxThread> {
  const path = conversationPath(tenantId, account, contactId)
  const [doc, messages] = await Promise.all([
    request(path, { signal }),
    requestList<InboxMessage>(`${path}/messages?limit=100`, signal)
  ])
  if (!doc) throw new Error('The inbox received an unexpected response.')
  return {
    item: toInboxItem(
      account,
      doc as
        WhatsAppInboxConversationDocument | InstagramInboxConversationDocument
    ),
    messages
  }
}

export async function patchConversation(
  tenantId: string,
  item: InboxItem,
  updates: { status?: InboxConversationStatus; markAsRead?: true }
): Promise<void> {
  await request(conversationPath(tenantId, item.account, item.contactId), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates)
  })
}

export async function fetchAgentNames(
  tenantId: string,
  signal: AbortSignal
): Promise<Record<string, string>> {
  const body = (await request(
    `/api/agents?tenant_id=${encodeURIComponent(tenantId)}&limit=100`,
    { signal }
  )) as { agents?: { id: string; name: string }[] } | null
  return Object.fromEntries(
    (body?.agents ?? []).map(agent => [agent.id, agent.name])
  )
}
