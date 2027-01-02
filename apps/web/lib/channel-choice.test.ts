import { expect, it, vi, afterEach } from 'vitest'
import { issueChoice, readChoice } from './channel-choice'
afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})
it('binds a private account selection to one user, channel and workspace for ten minutes', () => {
  vi.stubEnv('ENCRYPTION_KEY', 'test-key')
  vi.useFakeTimers()
  const owner = { tenantId: 'a', userId: 'b', channel: 'instagram' }
  const ticket = issueChoice(owner, { token: 'private-credential' })
  expect(ticket).not.toContain('private-credential')
  expect(readChoice(ticket, owner)).toEqual({ token: 'private-credential' })
  for (const change of [
    { tenantId: 'c' },
    { userId: 'c' },
    { channel: 'whatsapp' }
  ]) {
    expect(() => readChoice(ticket, { ...owner, ...change })).toThrow()
  }
  expect(() => readChoice('invalid', owner)).toThrow()
  vi.advanceTimersByTime(600001)
  expect(() => readChoice(ticket, owner)).toThrow()
})
