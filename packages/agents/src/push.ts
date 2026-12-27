export type Delivery = {
  token: string
  userId: string
  tenantId: string
  agentId: string
  conversationId: string
  event: string
}
type Result = { status?: string; id?: string; details?: { error?: string } }
export type Outcome =
  | { ticket: string }
  | 'retry'
  | 'pending'
  | 'failed'
  | 'unregister'
  | 'done'
export type Gateway = (url: string, init: RequestInit) => Promise<Response>
export const maxAttempts = 6
export const maxChecks = 7

async function post(
  endpoint: 'send' | 'getReceipts',
  body: unknown,
  key: string,
  transport: Gateway
) {
  try {
    const response = await transport(
      'https://exp.host/--/api/v2/push/' + endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + key
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(6000)
      }
    )
    if (!response.ok) {
      console.warn('[push] Gateway returned', response.status)
      return null
    }
    return ((await response.json()) as { data?: unknown })?.data
  } catch {
    console.warn('[push] Gateway unavailable')
    return null
  }
}

function classify(result: Result | undefined, checking: boolean): Outcome {
  if (result?.status === 'ok') {
    if (checking) return 'done'
    if (typeof result.id === 'string' && result.id && result.id.length <= 256)
      return { ticket: result.id }
  }
  if (result?.status !== 'error') return checking ? 'pending' : 'retry'
  switch (result.details?.error) {
    case 'DeviceNotRegistered':
      return 'unregister'
    case 'MessageTooBig':
    case 'MismatchSenderId':
    case 'InvalidCredentials':
      return 'failed'
    // Only an explicit negative receipt may cause a resend. An inconclusive
    // receipt lookup preserves the ticket and polls again instead.
    default:
      return 'retry'
  }
}

export async function sendExpoAlerts(
  devices: Delivery[],
  server: string,
  key: string,
  transport: Gateway = fetch
): Promise<Outcome[]> {
  const outcomes: Outcome[] = []
  for (let offset = 0; offset < devices.length; offset += 100) {
    const batch = devices.slice(offset, offset + 100)
    // Never spread input objects onto the wire. Only routing IDs, the
    // registered device address and a generic message leave the server.
    const messages = batch.map(
      ({ token, userId, tenantId, agentId, conversationId, event }) => ({
        to: token,
        title: 'Vibesboard',
        channelId: 'activity',
        sound: 'default',
        ttl: 3600,
        body:
          event === 'handoff'
            ? 'A conversation needs your attention.'
            : 'New conversation activity.',
        data: { server, userId, tenantId, agentId, conversationId }
      })
    )
    const data = await post('send', messages, key, transport)
    for (let i = 0; i < batch.length; i++)
      outcomes.push(classify(Array.isArray(data) ? data[i] : undefined, false))
  }
  return outcomes
}

export async function getExpoReceipts(
  ids: string[],
  key: string,
  transport: Gateway = fetch
): Promise<Outcome[]> {
  if (!ids.length) return []
  const data = await post('getReceipts', { ids }, key, transport)
  const receipts = (data && typeof data === 'object' ? data : {}) as Record<
    string,
    Result
  >
  return ids.map(id => classify(receipts[id], true))
}

export type Progress = {
  attempts: number
  checks: number
  ticket: string | null
}
export function nextDelivery(job: Progress, outcome: Outcome) {
  if (typeof outcome === 'object')
    return { ticket: outcome.ticket, checks: 0, delay: 15 }
  if (outcome === 'pending' && job.ticket && job.checks < maxChecks) {
    return {
      ticket: job.ticket,
      checks: job.checks,
      delay: Math.min(480, 15 * 2 ** job.checks)
    }
  }
  if (outcome === 'retry' && job.attempts < maxAttempts) {
    return { ticket: null, checks: 0, delay: 2 ** (job.attempts - 1) }
  }
  return null
}
