import { isUuid } from '@vibesboard/utils'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import { getAccountWithToken as whatsappAccount } from '@vibesboard/channel-whatsapp/accounts'
import { getAccountWithToken as instagramAccount } from '@vibesboard/channel-instagram/accounts'
import { getConversation as whatsappThread } from '@vibesboard/channel-whatsapp/conversations'
import { getConversation as instagramThread } from '@vibesboard/channel-instagram/conversations'
import * as whatsapp from '@vibesboard/channel-whatsapp/messages'
import * as instagram from '@vibesboard/channel-instagram/messages'
import { requireTenantMember } from '@/lib/auth/route-handler'
import {
  classify,
  fetchMedia,
  maximumBytes,
  MediaError,
  readBounded,
  sendMedia,
  type Channel
} from './inbox-media'

type Target = {
  tenantId: string
  accountId: string
  contactId: string
  channel: Channel
}

async function credentials({
  channel,
  tenantId,
  accountId,
  contactId
}: Target) {
  if (channel === 'whatsapp') {
    const { account, accessToken } = await whatsappAccount(tenantId, accountId)
    return {
      sender: account.phoneNumberId,
      from: account.displayPhoneNumber,
      recipient: contactId,
      accessToken
    }
  }
  const { account, accessToken } = await instagramAccount(tenantId, accountId)
  return {
    direct: account.scopes?.includes('instagram_business_manage_messages'),
    sender: account.pageId,
    from: account.pageId,
    recipient: contactId,
    accessToken
  }
}

const missing = () =>
  Response.json({ error: 'Attachment not found.' }, { status: 404 })

async function readMedia(
  request: Request,
  target: Target,
  conversationId: string
) {
  const messageId = new URL(request.url).searchParams.get('message_id')
  if (!isUuid(messageId)) return missing()
  const ops = target.channel === 'whatsapp' ? whatsapp : instagram
  const media = await ops.findMedia(target.tenantId, conversationId, messageId)
  if (!media) return missing()
  const result = await fetchMedia(
    target.channel,
    await credentials(target),
    media
  )
  return new Response(new Uint8Array(result.bytes), {
    headers: {
      'Content-Type': result.type,
      'Content-Length': String(result.bytes.byteLength),
      'Cache-Control': 'private, no-store',
      'Content-Disposition':
        'attachment; filename="attachment.' + result.extension + '"',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox"
    }
  })
}

async function deliver(
  request: Request,
  target: Target,
  thread: { id: string; windowExpiresAt: string },
  userId: string
) {
  const { channel, tenantId, accountId, contactId } = target
  const expiry = Date.parse(thread.windowExpiresAt)
  const closed = () =>
    Response.json(
      { error: 'The 24-hour messaging window has expired.' },
      { status: 400 }
    )
  if (!(expiry > Date.now())) return closed()
  const bytes = await readBounded(request, maximumBytes)
  const media = classify(
    bytes,
    request.headers.get('content-type') || '',
    channel
  )
  const account = await credentials(target)
  if (!(expiry > Date.now())) return closed()
  const { messageId, ref } = await sendMedia(channel, account, media)
  const record = {
    tenantId,
    accountId,
    conversationId: thread.id,
    sentBy: userId,
    from: account.from,
    mediaUrl: ref,
    timestampOriginal: new Date(),
    text: '[' + media.kind[0].toUpperCase() + media.kind.slice(1) + ']'
  }
  if (channel === 'whatsapp') {
    const { id } = await whatsapp.persistOutboundMessage({
      ...record,
      type: media.kind,
      contactPhone: contactId,
      waMessageId: messageId
    })
    return Response.json({ id }, { status: 201 })
  }
  if (media.kind === 'document')
    throw new MediaError('Unsupported attachment.', 415)
  const { id } = await instagram.persistOutboundMessage({
    ...record,
    type: media.kind,
    contactIgsid: contactId,
    igMessageId: messageId
  })
  return Response.json({ id }, { status: 201 })
}

export async function handleInboxMedia(request: Request, target: Target) {
  const { channel, tenantId, accountId, contactId } = target
  if (!isUuid(tenantId) || !isUuid(accountId) || !/^\d{1,64}$/.test(contactId))
    return missing()
  const member = await requireTenantMember(tenantId)
  if (!member.ok) return member.response
  const isWA = channel === 'whatsapp'
  if (
    !(await isFeatureEnabled(
      tenantId,
      isWA ? 'WHATSAPP_INBOX' : 'INSTAGRAM_INBOX'
    ))
  )
    return Response.json({ error: 'Inbox is disabled.' }, { status: 403 })
  try {
    const conversation = isWA ? whatsappThread : instagramThread
    const thread = await conversation(tenantId, accountId, contactId)
    if (!thread) return missing()
    if (request.method === 'GET')
      return await readMedia(request, target, thread.id)
    return await deliver(request, target, thread, member.user.id)
  } catch (error) {
    if (error instanceof MediaError)
      return Response.json({ error: error.message }, { status: error.status })
    // Provider error bodies and network exceptions can contain signed URLs.
    return Response.json(
      {
        error: 'Attachment unavailable. Check the conversation before retrying.'
      },
      { status: 502 }
    )
  }
}
