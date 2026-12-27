import type { Api } from './api'

export type AgentSummary = {
  id: string
  name: string
  totalResponseCount: number
}

export interface Notice {
  tenantId: string
  id: string
  agentId: string
  conversationId?: string
  event: 'completed' | 'handoff' | 'agent_handoff'
  summary?: string | null
  read: boolean
  createdAt: string
}

export async function getActivity(
  api: Api,
  tenantId: string,
  unread: boolean,
  signal?: AbortSignal
) {
  const path =
    '/api/notifications?tenant_id=' +
    encodeURIComponent(tenantId) +
    '&limit=50' +
    (unread ? '&unread=true' : '')
  const { notifications } = await api<{ notifications: Notice[] }>(path, {
    signal
  })
  return notifications.filter(
    n => n.tenantId === tenantId && (!unread || !n.read)
  )
}

export async function markRead(api: Api, tenantId: string, rows: Notice[]) {
  const ids = rows
    .filter(n => n.tenantId === tenantId && !n.read)
    .map(n => n.id)
  if (!ids.length) return
  await api('/api/notifications?tenant_id=' + encodeURIComponent(tenantId), {
    method: 'PATCH',
    body: JSON.stringify({ ids })
  })
}

export function targetAgent(agents: AgentSummary[], row: Notice) {
  if (!row.conversationId || !/^[a-zA-Z0-9_-]{1,128}$/.test(row.conversationId))
    return
  return agents.find(a => a.id === row.agentId)
}

export function rankAgents(
  agents: AgentSummary[],
  usage?: Record<string, number>
) {
  return agents
    .map(a => ({
      ...a,
      count: usage ? (usage[a.id] ?? 0) : (a.totalResponseCount ?? 0)
    }))
    .sort((a, b) => b.count - a.count)
}

// APIs cap each source independently. Indicate a sample when the entire
// visible page is from today rather than implying a complete daily total.
export function dailyBrief(
  notifications: Notice[],
  enquiries?: { createdAt: string }[],
  now = new Date()
) {
  const localDate = now.toDateString()
  const today = (row: { createdAt: string }) =>
    new Date(row.createdAt).toDateString() === localDate
  const recent = notifications.filter(today)
  const received = enquiries?.filter(today).length
  return {
    handoffs: recent.filter(n => n.event === 'handoff').length,
    transfers: recent.filter(n => n.event === 'agent_handoff').length,
    completed: recent.filter(n => n.event === 'completed').length,
    enquiries: received,
    limited: recent.length === 50 || received === 100
  }
}
