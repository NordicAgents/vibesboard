import { describe, expect, it, vi } from 'vitest'
import { sendExpoAlerts, getExpoReceipts, nextDelivery } from '../push.ts'

const recipient = {
  token: 'ExpoPushToken[test]',
  userId: 'user',
  tenantId: 'workspace',
  agentId: 'agent',
  conversationId: 'conversation',
  event: 'handoff',
  summary: 'Never send a transcript'
}
const server = 'https://test.example'
describe('mobile delivery', () => {
  it('keeps ticket order and sends only routing IDs and generic text', async () => {
    const transport = vi.fn(async (_url: string, _options: RequestInit) =>
      Response.json({
        data: [
          { status: 'ok', id: 'A' },
          { status: 'error', details: { error: 'DeviceNotRegistered' } }
        ]
      })
    )
    expect(
      await sendExpoAlerts([recipient, recipient], server, 'key', transport)
    ).toEqual([{ ticket: 'A' }, 'unregister'])
    const init = transport.mock.calls[0]![1]
    expect(JSON.parse(String(init.body))[0].data).toEqual({
      server,
      tenantId: 'workspace',
      agentId: 'agent',
      conversationId: 'conversation',
      userId: 'user'
    })
    expect(init.body).not.toContain(recipient.summary)
    expect(init.headers).toMatchObject({ Authorization: 'Bearer key' })
    expect(init.redirect).toBe('error')
  })
  it('batches at 100 and retries transport errors and gateway throttling', async () => {
    const transport = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
    const recipients = Array.from({ length: 201 }, () => recipient)
    expect(await sendExpoAlerts(recipients, server, 'key', transport)).toEqual(
      recipients.map(() => 'retry')
    )
    expect(transport).toHaveBeenCalledTimes(3)
  })
  it('matches receipts by id, handles missing results and distinguishes permanent from transient errors', async () => {
    const transport = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({
        data: {
          b: { status: 'ok' },
          a: { status: 'error', details: { error: 'DeviceNotRegistered' } },
          c: { status: 'error', details: { error: 'MessageRateExceeded' } },
          d: { status: 'error', details: { error: 'MessageTooBig' } }
        }
      })
    )
    const ids = ['a', 'b', 'c', 'd', 'e']
    expect(await getExpoReceipts(ids, 'key', transport)).toEqual([
      'unregister',
      'done',
      'retry',
      'failed',
      'pending'
    ])
    const [url, init] = transport.mock.calls[0]!
    expect(url).toMatch(/getReceipts$/)
    expect(JSON.parse(String(init.body))).toEqual({ ids })
  })
  it('does not resend accepted messages when the receipt gateway is down', async () => {
    const [outcome] = await getExpoReceipts(
      ['A'],
      'key',
      async () => new Response(null, { status: 503 })
    )
    expect(
      nextDelivery({ attempts: 1, checks: 1, ticket: 'A' }, outcome)
    ).toEqual({ ticket: 'A', checks: 1, delay: 30 })
  })
  it('backs off, bounds sends and receipt checks, and waits before checking a new ticket', () => {
    const job = { attempts: 3, checks: 0, ticket: null }
    expect(nextDelivery(job, 'retry')).toEqual({
      ticket: null,
      checks: 0,
      delay: 4
    })
    expect(nextDelivery({ ...job, attempts: 6 }, 'retry')).toBeNull()
    expect(nextDelivery(job, { ticket: 'A' })).toEqual({
      ticket: 'A',
      checks: 0,
      delay: 15
    })
    expect(
      nextDelivery({ ...job, ticket: 'A', checks: 7 }, 'pending')
    ).toBeNull()
    expect(nextDelivery({ ...job, ticket: 'B', checks: 2 }, 'retry')).toEqual({
      ticket: null,
      checks: 0,
      delay: 4
    })
    expect(nextDelivery(job, 'failed')).toBeNull()
  })
})
