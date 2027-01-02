import { describe, expect, it } from 'vitest'

import {
  agentAskRequestSchema,
  notificationConfigSchema,
  patchAgentSchema,
  upsertAgentSchema
} from './schema.ts'

describe('upsertAgentSchema public access default', () => {
  it('keeps newly created agents private unless public access is explicit', () => {
    const parsed = upsertAgentSchema.parse({
      name: 'Support agent',
      instructions: 'Answer customer support questions accurately.'
    })

    expect(parsed.allowAnonymous).toBe(false)
  })
})

describe('patchAgentSchema', () => {
  it('returns only the fields the caller sent', () => {
    // A default leaking in here would overwrite saved settings: PATCHing the
    // name alone would also clear the agent's tools and files.
    expect(patchAgentSchema.parse({})).toEqual({})
    expect(patchAgentSchema.parse({ name: 'Renamed' })).toEqual({
      name: 'Renamed'
    })
  })

  it('still validates the fields it is given', () => {
    expect(patchAgentSchema.safeParse({ name: 'x' }).success).toBe(false)
    expect(
      patchAgentSchema.safeParse({ retrievalStrategy: 'nope' }).success
    ).toBe(false)
  })
})

describe('notificationConfigSchema', () => {
  it('fills in the defaults of omitted channels', () => {
    expect(notificationConfigSchema.parse({ enabled: true })).toEqual({
      enabled: true,
      events: ['completed', 'handoff'],
      inApp: { enabled: true },
      email: { enabled: false },
      webhook: { enabled: false }
    })
  })
})

it('accepts a saved Ask AI session without a source and preserves scoped sources', () => {
  for (const source of [null, undefined, 'visitor-chat']) {
    const request = agentAskRequestSchema.parse({
      question: 'What needs follow-up?', sessionId: 'owner-chat', contextConversationId: source
    })
    expect(request.contextConversationId).toBe(source ?? undefined)
  }
})
