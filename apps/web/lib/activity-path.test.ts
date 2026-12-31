import { describe, expect, it } from 'vitest'
import { normaliseActivityPath } from './activity-path'

describe('normaliseActivityPath', () => {
  it('keeps the screen and drops anything identifying', () => {
    expect(normaliseActivityPath('/agents')).toBe('/agents')
    expect(
      normaliseActivityPath(
        '/agents/01a2b772-4420-7073-92d5-8de95fb360ef/conversations/new?q=secret'
      )
    ).toBe('/agents/:id/conversations/new')
    expect(normaliseActivityPath('/settings/tenant/team/')).toBe(
      '/settings/tenant/team'
    )
  })

  it('ignores anything outside the signed-in app', () => {
    expect(normaliseActivityPath('/invite/abc123')).toBeNull()
    expect(normaliseActivityPath('/acme/support-bot')).toBeNull()
    expect(normaliseActivityPath('/')).toBeNull()
    expect(normaliseActivityPath('https://evil.test/agents')).toBeNull()
  })

  it('does not let free text through as a path segment', () => {
    expect(normaliseActivityPath('/agents/jane%40example.com')).toBe(
      '/agents/:id'
    )
  })
})
