import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const events: string[] = []
const reserveAgentResponseSlot = vi.fn(async () => {
  events.push('reserve')
  return true
})
const incrementAgentResponseCount = vi.fn(async () => undefined)
const runAgentStream = vi.fn(async () => {
  events.push('model')
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.close()
    }
  })
})
const consumeRateLimit = vi.fn(async () => ({
  allowed: true,
  limit: 20,
  remaining: 19,
  resetAt: new Date('2026-08-12T12:01:00.000Z')
}))

const agent = {
  id: '00000000-0000-4000-8000-000000000001',
  tenantId: '00000000-0000-4000-8000-000000000002',
  userId: '00000000-0000-4000-8000-000000000003',
  name: 'Public agent',
  slug: 'public-agent',
  allowAnonymous: true,
  maxAgentResponses: 10,
  totalResponseCount: 9,
  maxResponses: null,
  handoffTargets: [],
  memoryEnabled: false,
  mode: 'provider'
}

vi.mock('@vibesboard/agents/server', () => ({
  getAgentById: vi.fn(async () => agent),
  getAgentNamesByTenant: vi.fn(async () => ({}))
}))
vi.mock('@vibesboard/agents/schema', () => ({
  publicAgentChatRequestSchema: { parse: (value: unknown) => value }
}))
const conversation = {
  id: '00000000-0000-4000-8000-000000000004',
  responseCounts: {} as Record<string, number>,
  messages: [] as unknown[],
  summary: null,
  summaryResponseCount: 0
}
const ensureConversation = vi.fn(
  async (_args: Record<string, unknown>) => conversation
)
const updateConversationMessages = vi.fn()
vi.mock('@vibesboard/agents/conversations', () => ({
  ensureConversation,
  updateConversationMessages,
  getConversation: vi.fn(),
  recordConversationHandoff: vi.fn()
}))
vi.mock('@vibesboard/agents/auto-summarize', () => ({
  maybeAutoSummarize: vi.fn()
}))
vi.mock('@vibesboard/ai/runtime', () => ({ runAgentStream }))
vi.mock('@/lib/agent-cookies', () => ({
  ensureExternalSessionId: vi.fn(async () => 'external-session')
}))
vi.mock('@/lib/access-gate', () => ({
  hasValidAccessCookie: vi.fn(async () => false)
}))
vi.mock('@vibesboard/utils', () => ({ nanoid: () => 'generated-id' }))
vi.mock('@vibesboard/ai/completion', () => ({
  detectCompletionMarker: vi.fn(),
  extractHandoffTarget: vi.fn(),
  stripCompletionMarkers: (value: string) => value,
  wrapStreamWithCompletionDetection: (stream: ReadableStream) => stream
}))
vi.mock('@vibesboard/agents/notifications', () => ({
  dispatchAgentNotification: vi.fn(),
  mapCompletionToEvent: vi.fn()
}))
vi.mock('@vibesboard/ai/handoff', () => ({
  validateHandoff: vi.fn(),
  buildHandoffContext: vi.fn()
}))
vi.mock('@vibesboard/ai/agent-memory', () => ({
  recallMemory: vi.fn(),
  ingestMemory: vi.fn()
}))
vi.mock('@vibesboard/adapter-postgres/client', () => ({
  getMigrateDb: vi.fn()
}))
vi.mock('@/lib/usage', () => ({
  checkUsageLimit: vi.fn(async () => ({ allowed: true })),
  recordUsage: vi.fn(),
  usageLimitResponse: vi.fn()
}))
vi.mock('@vibesboard/policy/rate-limit', () => ({
  consumeRateLimit,
  getRateLimitSalt: () => 'test-rate-limit-salt-that-is-long-enough',
  getTrustedClientAddress: () => '203.0.113.10'
}))
vi.mock('@vibesboard/agents/limits', () => ({
  incrementAgentResponseCount,
  reserveAgentResponseSlot
}))
vi.mock('@vibesboard/adapter-openai', () => ({
  OPENAI_CHAT_MODEL: 'test-model'
}))

const { POST } = await import('./route.ts')

function request() {
  return new NextRequest('http://localhost/api/public/agents/agent/chat', {
    method: 'POST',
    body: JSON.stringify({
      messages: [{ id: 'm1', role: 'user', content: 'hello' }]
    })
  })
}

describe('public chat lifetime cap', () => {
  beforeEach(() => {
    events.length = 0
    reserveAgentResponseSlot.mockReset()
    reserveAgentResponseSlot.mockImplementation(async () => {
      events.push('reserve')
      return true
    })
    runAgentStream.mockClear()
    incrementAgentResponseCount.mockClear()
    consumeRateLimit.mockReset()
    consumeRateLimit.mockResolvedValue({
      allowed: true,
      limit: 20,
      remaining: 19,
      resetAt: new Date('2026-08-12T12:01:00.000Z')
    })
  })

  it('atomically reserves a capped response before invoking the model', async () => {
    const response = await POST(request(), {
      params: Promise.resolve({ agentId: agent.id })
    })

    expect(response.status).toBe(200)
    expect(events).toEqual(['reserve', 'model'])
  })

  it('does not invoke the model when the atomic reservation is rejected', async () => {
    reserveAgentResponseSlot.mockResolvedValueOnce(false)

    const response = await POST(request(), {
      params: Promise.resolve({ agentId: agent.id })
    })

    expect(response.status).toBe(403)
    expect(runAgentStream).not.toHaveBeenCalled()
  })

  it('returns 429 before inference when a public-chat rate limit is reached', async () => {
    consumeRateLimit.mockResolvedValueOnce({
      allowed: false,
      limit: 12,
      remaining: 0,
      resetAt: new Date(Date.now() + 30_000)
    })

    const response = await POST(request(), {
      params: Promise.resolve({ agentId: agent.id })
    })

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBeTruthy()
    expect(runAgentStream).not.toHaveBeenCalled()
    expect(reserveAgentResponseSlot).not.toHaveBeenCalled()
  })
})

describe('public chat conversation', () => {
  const chat = (body: unknown) =>
    POST(
      new NextRequest('http://localhost/api/public/agents/agent/chat', {
        method: 'POST',
        body: JSON.stringify(body)
      }),
      { params: Promise.resolve({ agentId: agent.id }) }
    )
  const saved = [
    { id: 's1', role: 'user', content: 'I am Anna' },
    { id: 's2', role: 'assistant', content: 'x'.repeat(5_000) }
  ]
  beforeEach(() => {
    vi.clearAllMocks()
    conversation.messages = saved
    conversation.responseCounts = {}
    Object.assign(agent, { maxResponses: null })
  })

  it('starts a new conversation on every visit', async () => {
    await chat({ messages: [{ id: 'a', role: 'user', content: 'hi' }] })
    expect(ensureConversation.mock.calls[0][0]).toMatchObject({
      startNew: true
    })
  })

  it('returns both retry headers on a first-turn embedded model failure', async () => {
    runAgentStream.mockRejectedValueOnce(new Error('provider down'))
    const response = await chat({
      embed: true,
      messages: [{ id: 'a', role: 'user', content: 'hello' }]
    })
    expect(response.status).toBe(500)
    expect(response.headers.get('x-conversation-id')).toBe(conversation.id)
    expect(response.headers.get('x-visitor-token')).toMatch(
      /^external-session\./
    )
  })

  it('continues from the saved chat and stores the message before the model runs', async () => {
    runAgentStream.mockRejectedValueOnce(new Error('provider down'))
    const response = await chat({
      conversationId: conversation.id,
      messages: [{ id: 'a', role: 'user', content: 'and Sunday?' }]
    })
    expect(response.status).toBe(500)
    expect(response.headers.get('x-conversation-id')).toBe(conversation.id)
    expect(updateConversationMessages).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: [...saved, { id: 'a', role: 'user', content: 'and Sunday?' }]
      })
    )
  })

  it('explains a message that is too long', async () => {
    const response = await chat({
      messages: [{ role: 'user', content: 'y'.repeat(4_001) }]
    })
    expect(response.status).toBe(400)
    expect((await response.json()).message).toMatch(/too long/)
  })

  it('refuses a conversation that has used up its replies', async () => {
    Object.assign(agent, { maxResponses: 2 })
    conversation.responseCounts = { [agent.id]: 2 }
    const response = await chat({
      conversationId: conversation.id,
      messages: [{ role: 'user', content: 'more' }]
    })
    expect(response.status).toBe(403)
    expect(runAgentStream).not.toHaveBeenCalled()
  })
})
