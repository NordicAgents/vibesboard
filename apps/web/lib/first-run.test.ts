import { describe, expect, it } from 'vitest'

import {
  isAgentDraftReady,
  isEmailDeliveryConfigured,
  isGoogleSignInEnabled,
  MIN_INSTRUCTIONS_LENGTH
} from './first-run'

describe('isGoogleSignInEnabled', () => {
  it('needs both the client id and secret', () => {
    expect(isGoogleSignInEnabled({})).toBe(false)
    expect(isGoogleSignInEnabled({ AUTH_GOOGLE_ID: 'a' })).toBe(false)
    expect(
      isGoogleSignInEnabled({ AUTH_GOOGLE_ID: 'a', AUTH_GOOGLE_SECRET: 'b' })
    ).toBe(true)
  })
})

describe('isEmailDeliveryConfigured', () => {
  it('follows the Resend key', () => {
    expect(isEmailDeliveryConfigured({})).toBe(false)
    expect(isEmailDeliveryConfigured({ RESEND_API_KEY: 're_x' })).toBe(true)
  })
})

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
