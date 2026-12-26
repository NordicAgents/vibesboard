import { beforeEach, describe, expect, it, vi } from 'vitest'
import { handleInboxMedia } from './inbox-media-route'

const dependencies = vi.hoisted(() => ({
  member: vi.fn(),
  flag: vi.fn(),
  conversation: vi.fn(),
  account: vi.fn(),
  findMedia: vi.fn(),
  persist: vi.fn(),
  provider: vi.fn()
}))
vi.mock('@/lib/auth/route-handler', () => ({
  requireTenantMember: dependencies.member
}))
vi.mock('@vibesboard/policy/features', () => ({
  isFeatureEnabled: dependencies.flag
}))
vi.mock('@vibesboard/channel-whatsapp/conversations', () => ({
  getConversation: dependencies.conversation
}))
vi.mock('@vibesboard/channel-whatsapp/accounts', () => ({
  getAccountWithToken: dependencies.account
}))
vi.mock('@vibesboard/channel-whatsapp/messages', () => ({
  findMedia: dependencies.findMedia,
  persistOutboundMessage: dependencies.persist
}))
vi.mock('@vibesboard/channel-instagram/conversations', () => ({
  getConversation: dependencies.conversation
}))
vi.mock('@vibesboard/channel-instagram/accounts', () => ({
  getAccountWithToken: dependencies.account
}))
vi.mock('@vibesboard/channel-instagram/messages', () => ({
  findMedia: dependencies.findMedia,
  persistOutboundMessage: dependencies.persist
}))
vi.mock('@vibesboard/utils', () => ({
  isUuid: (id: string) => /^[a-z]+$/.test(id)
}))

const target = {
  tenantId: 'workspace',
  accountId: 'account',
  contactId: '1201',
  channel: 'whatsapp'
} as const
const request = () =>
  new Request('https://example.org/media?message_id=message')
const upload = () =>
  new Request('https://example.org/media', {
    method: 'POST',
    body: new Uint8Array([255, 216, 255, 224]),
    headers: { 'content-type': 'image/jpeg' }
  })

describe('inbox media permissions', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    dependencies.member.mockResolvedValue({ ok: true, user: { id: 'member' } })
    dependencies.flag.mockResolvedValue(true)
    dependencies.conversation.mockResolvedValue({
      id: 'thread',
      windowExpiresAt: new Date(Date.now() + 30000).toISOString()
    })
    dependencies.account.mockResolvedValue({
      account: { phoneNumberId: '5001', displayPhoneNumber: '5001' },
      accessToken: 'test'
    })
  })
  it('rejects outsiders and disabled inboxes before any media lookups', async () => {
    dependencies.member.mockResolvedValueOnce({
      ok: false,
      response: new Response(null, { status: 403 })
    })
    expect((await handleInboxMedia(request(), target)).status).toBe(403)
    dependencies.flag.mockResolvedValueOnce(false)
    expect((await handleInboxMedia(upload(), target)).status).toBe(403)
    expect(dependencies.conversation).not.toHaveBeenCalled()
    expect(dependencies.account).not.toHaveBeenCalled()
  })
  it('scopes reads to the selected workspace, account, contact and message', async () => {
    dependencies.findMedia.mockResolvedValueOnce(null)
    expect((await handleInboxMedia(request(), target)).status).toBe(404)
    expect(dependencies.conversation).toHaveBeenCalledWith(
      'workspace',
      'account',
      '1201'
    )
    expect(dependencies.findMedia).toHaveBeenCalledWith(
      'workspace',
      'thread',
      'message'
    )
    expect(dependencies.account).not.toHaveBeenCalled()
  })
  it('denies sends outside the reply window before opening credentials', async () => {
    dependencies.conversation.mockResolvedValueOnce({
      id: 'thread',
      windowExpiresAt: '2020-01-01'
    })
    expect((await handleInboxMedia(upload(), target)).status).toBe(400)
    expect(dependencies.account).not.toHaveBeenCalled()
  })
  it('persists only successful media and omits its raw handle', async () => {
    vi.stubGlobal('fetch', dependencies.provider)
    try {
      dependencies.provider
        .mockResolvedValueOnce(Response.json({ id: '4000' }))
        .mockResolvedValueOnce(Response.json({ messages: [{ id: 'sent' }] }))
      dependencies.persist.mockResolvedValueOnce({
        id: 'saved',
        mediaUrl: '4000'
      })
      const response = await handleInboxMedia(upload(), target)
      expect(response.status).toBe(201)
      expect(await response.json()).toEqual({ id: 'saved' })
      expect(dependencies.persist).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 'workspace',
          accountId: 'account',
          conversationId: 'thread',
          sentBy: 'member',
          type: 'image',
          mediaUrl: '4000'
        })
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
