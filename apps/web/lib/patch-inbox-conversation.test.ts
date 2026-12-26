import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PATCH as whatsapp } from '@/app/api/tenants/[id]/whatsapp-inbox/accounts/[accountId]/conversations/[contactPhone]/route'
import { PATCH as instagram } from '@/app/api/tenants/[id]/instagram-inbox/accounts/[accountId]/conversations/[contactId]/route'

const mocks = vi.hoisted(() => ({
  requireTenantMember: vi.fn(),
  getAgentForMember: vi.fn(),
  isFeatureEnabled: vi.fn(),
  isMemberOfTenant: vi.fn(),
  getInboxAccount: vi.fn(),
  resumeConversation: vi.fn(),
  operations: {
    getConversation: vi.fn(),
    updateConversationStatus: vi.fn(),
    updateConversationAgentSettings: vi.fn(),
    markAsRead: vi.fn(),
    assignConversation: vi.fn()
  }
}))

vi.mock('@/lib/auth/route-handler', () => ({
  requireTenantMember: mocks.requireTenantMember
}))
vi.mock('@vibesboard/policy/features', () => ({
  isFeatureEnabled: mocks.isFeatureEnabled
}))
vi.mock('@vibesboard/policy/permissions', () => ({
  isMemberOfTenant: mocks.isMemberOfTenant
}))
vi.mock('@vibesboard/agents/server', () => ({
  getAgentForMember: mocks.getAgentForMember
}))
vi.mock('@vibesboard/agents/conversations', () => ({
  resumeConversation: mocks.resumeConversation
}))
vi.mock('@vibesboard/channel-whatsapp/accounts', () => ({
  getInboxAccount: mocks.getInboxAccount
}))
vi.mock('@vibesboard/channel-instagram/accounts', () => ({
  getInboxAccount: mocks.getInboxAccount
}))
vi.mock('@vibesboard/channel-whatsapp/conversations', () => mocks.operations)
vi.mock('@vibesboard/channel-instagram/conversations', () => mocks.operations)

const id = '019340aa-abcd-7def-8910-abcdef000004'
const tenantId = 'studio'
const accountId = 'account'
const contactId = '123'

describe.each([
  { name: 'WhatsApp', handler: whatsapp },
  { name: 'Instagram', handler: instagram }
])('$name conversation updates', ({ handler }) => {
  function patch(body: object) {
    const req = new NextRequest('https://example.test/conversation', {
      method: 'PATCH',
      body: JSON.stringify(body)
    })
    return handler(req, {
      params: Promise.resolve({
        id: tenantId,
        accountId,
        contactId,
        contactPhone: contactId
      })
    })
  }
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.requireTenantMember.mockResolvedValue({ ok: true })
    mocks.isFeatureEnabled.mockResolvedValue(true)
    mocks.operations.getConversation.mockResolvedValue({
      agentConversationId: 'core'
    })
    mocks.getInboxAccount.mockResolvedValue({ assignedAgentId: 'default' })
    mocks.resumeConversation.mockResolvedValue(undefined)
  })

  it('resumes the account default without persisting an override', async () => {
    const body = { agentHandedOff: false, agentPaused: false }
    expect((await patch(body)).status).toBe(200)
    expect(mocks.getInboxAccount).toHaveBeenCalledWith(tenantId, accountId)
    expect(mocks.resumeConversation).toHaveBeenCalledWith(
      tenantId,
      'default',
      'core'
    )
    expect(
      mocks.operations.updateConversationAgentSettings
    ).toHaveBeenCalledWith(tenantId, accountId, contactId, body)
  })

  it('leaves the channel paused if the core handoff cannot be cleared', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      mocks.resumeConversation.mockRejectedValueOnce(new Error('unavailable'))
      expect(
        (await patch({ agentPaused: false, agentHandedOff: false })).status
      ).toBe(500)
      expect(
        mocks.operations.updateConversationAgentSettings
      ).not.toHaveBeenCalled()
    } finally {
      log.mockRestore()
    }
  })

  it('blocks non-members before any account lookup or channel updates', async () => {
    mocks.requireTenantMember.mockResolvedValueOnce({
      ok: false,
      response: new Response(null, { status: 403 })
    })
    expect((await patch({ agentHandedOff: false })).status).toBe(403)
    expect(mocks.isFeatureEnabled).not.toHaveBeenCalled()
    expect(mocks.operations.getConversation).not.toHaveBeenCalled()
    expect(
      mocks.operations.updateConversationAgentSettings
    ).not.toHaveBeenCalled()
  })

  it('uses the conversation override before fetching account credentials', async () => {
    mocks.operations.getConversation.mockResolvedValue({
      agentConversationId: 'core',
      assignedAgentId: 'override'
    })
    expect((await patch({ agentHandedOff: false })).status).toBe(200)
    expect(mocks.resumeConversation).toHaveBeenCalledWith(
      tenantId,
      'override',
      'core'
    )
    expect(mocks.getInboxAccount).not.toHaveBeenCalled()
  })

  it('rejects a foreign agent before changing any other field', async () => {
    expect(
      (await patch({ assignedAgentId: id, markAsRead: true, status: 'open' }))
        .status
    ).toBe(404)
    expect(mocks.getAgentForMember).toHaveBeenCalledWith(tenantId, id)
    expect(mocks.operations.markAsRead).not.toHaveBeenCalled()
    expect(mocks.operations.updateConversationStatus).not.toHaveBeenCalled()
    expect(
      mocks.operations.updateConversationAgentSettings
    ).not.toHaveBeenCalled()
  })

  it('rejects an assignee outside this workspace', async () => {
    expect((await patch({ assignedTo: id })).status).toBe(404)
    expect(mocks.isMemberOfTenant).toHaveBeenCalledWith(id, tenantId)
    expect(mocks.operations.assignConversation).not.toHaveBeenCalled()
  })

  it('supports valid updates and clearing an override', async () => {
    mocks.getAgentForMember.mockResolvedValue({ id })
    expect(
      (
        await patch({
          assignedAgentId: id,
          status: 'resolved',
          markAsRead: true
        })
      ).status
    ).toBe(200)
    expect(mocks.operations.markAsRead).toHaveBeenCalledWith(
      tenantId,
      accountId,
      contactId
    )
    expect(mocks.operations.updateConversationStatus).toHaveBeenCalledWith(
      tenantId,
      accountId,
      contactId,
      'resolved'
    )
    expect((await patch({ assignedAgentId: null })).status).toBe(200)
    expect(
      mocks.operations.updateConversationAgentSettings
    ).toHaveBeenLastCalledWith(tenantId, accountId, contactId, {
      assignedAgentId: null
    })
  })

  it('checks feature access and rejects malformed flags before changing state', async () => {
    mocks.isFeatureEnabled.mockResolvedValueOnce(false)
    expect((await patch({ agentPaused: true })).status).toBe(403)
    expect((await patch({ agentPaused: 'yes' })).status).toBe(400)
    expect(
      mocks.operations.updateConversationAgentSettings
    ).not.toHaveBeenCalled()
  })
})
