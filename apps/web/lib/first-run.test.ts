import { describe, expect, it } from 'vitest'

import { isAgentDraftReady, MIN_INSTRUCTIONS_LENGTH } from './first-run'

describe('isAgentDraftReady', () => {
  const draft = {
    name: 'Cafe',
    instructions: 'x'.repeat(MIN_INSTRUCTIONS_LENGTH),
    greetingText: 'Hi'
  }

  it('accepts a draft at the minimum', () => {
    expect(isAgentDraftReady(draft)).toBe(true)
  })

  it('rejects a draft with a missing or short field', () => {
    expect(isAgentDraftReady({ ...draft, name: 'C' })).toBe(false)
    expect(isAgentDraftReady({ ...draft, instructions: 'short' })).toBe(false)
    expect(isAgentDraftReady({ ...draft, greetingText: '' })).toBe(false)
  })
})
