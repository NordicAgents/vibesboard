import { describe, expect, it } from 'vitest'
import {
  channelSection,
  inboxLink,
  connectionSummary
} from './channel-navigation'
describe('channel navigation', () => {
  it('groups management and conversations by task', () => {
    expect(channelSection('/instagram-inbox/accounts')).toBe('channels')
    expect(channelSection('/whatsapp-inbox/conversations')).toBe('inbox')
    expect(channelSection('/inbox')).toBe('inbox')
    expect(channelSection('/agents')).toBeNull()
  })
  it('preserves the provider and account scope of old links', () => {
    expect(inboxLink('instagram', 'a&b')).toBe(
      '/inbox?channel=instagram&account=a%26b'
    )
    expect(inboxLink('whatsapp')).toBe('/inbox?channel=whatsapp')
  })
  it('counts healthy accounts separately from connections needing attention', () => {
    expect(connectionSummary([])).toEqual({ ready: 0, issues: 0 })
    expect(
      connectionSummary([
        { status: 'active', webhookSubscribed: true },
        { status: 'active', webhookSubscribed: false },
        { status: 'disconnected', webhookSubscribed: true }
      ])
    ).toEqual({ ready: 1, issues: 2 })
  })
})
