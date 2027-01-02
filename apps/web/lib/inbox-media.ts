import { instagramGraph } from '@vibesboard/utils/meta-graph'
// Keep binary data in the provider's existing message storage. Never accept a
// file URL from a mobile client, and never send a page token to a CDN.
export type Channel = 'whatsapp' | 'instagram'
type Credentials = {
  direct?: boolean
  accessToken: string
  sender: string
  recipient: string
}
type MediaRef = { ref: string; messageId: string }
type Kind = 'image' | 'video' | 'audio' | 'document'
type Media = { type: string; kind: Kind; extension: string; bytes: Buffer }
const graph = 'https://graph.facebook.com/v27.0'
export const maximumBytes = 16_000_000
const imageBytes = 5_000_000

export class MediaError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
  }
}

export async function readBounded(input: Request | Response, limit: number) {
  const overflow = () => new MediaError('Attachment is too large.', 413)
  if (Number(input.headers.get('content-length')) > limit) throw overflow()
  if (!input.body) throw new MediaError('Empty attachment.', 400)
  const chunks: Uint8Array[] = []
  const reader = input.body.getReader()
  let size = 0
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      size += chunk.value.byteLength
      if (size > limit) {
        await reader.cancel().catch(() => {})
        throw overflow()
      }
      chunks.push(chunk.value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks, size)
}

type Format = {
  kind: Kind
  extension: string
  match: (data: Buffer) => boolean
  inboundOnly?: boolean
}
const has = (data: Buffer, signature: string, at = 0) =>
  data.subarray(at, at + signature.length).equals(Buffer.from(signature))
const formats = new Map<string, Format>([
  [
    'image/jpeg',
    {
      kind: 'image',
      extension: 'jpg',
      match: b => b[0] === 255 && b[1] === 216 && b[2] === 255
    }
  ],
  [
    'image/png',
    {
      kind: 'image',
      extension: 'png',
      match: b => b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    }
  ],
  [
    'image/webp',
    {
      kind: 'image',
      extension: 'webp',
      match: b => has(b, 'RIFF') && has(b, 'WEBP', 8),
      inboundOnly: true
    }
  ],
  [
    'image/gif',
    {
      kind: 'image',
      extension: 'gif',
      match: b => has(b, 'GIF87a') || has(b, 'GIF89a'),
      inboundOnly: true
    }
  ],
  [
    'video/mp4',
    { kind: 'video', extension: 'mp4', match: b => has(b, 'ftyp', 4) }
  ],
  [
    'audio/mp4',
    { kind: 'audio', extension: 'm4a', match: b => has(b, 'ftyp', 4) }
  ],
  [
    'audio/mpeg',
    {
      kind: 'audio',
      extension: 'mp3',
      match: b => has(b, 'ID3') || (b[0] === 255 && (b[1] & 224) === 224)
    }
  ],
  [
    'audio/aac',
    {
      kind: 'audio',
      extension: 'aac',
      match: b => b[0] === 255 && (b[1] & 246) === 240
    }
  ],
  [
    'audio/ogg',
    {
      kind: 'audio',
      extension: 'ogg',
      match: b => has(b, 'OggS') && b.subarray(0, 128).includes('OpusHead')
    }
  ],
  [
    'application/pdf',
    { kind: 'document', extension: 'pdf', match: b => has(b, '%PDF-') }
  ]
])

export function classify(
  bytes: Buffer,
  mime: string,
  channel: Channel,
  inbound = false
): Media {
  const supplied = mime.split(';')[0].trim().toLowerCase()
  const type = ['audio/x-m4a', 'audio/m4a'].includes(supplied)
    ? 'audio/mp4'
    : supplied
  const format = formats.get(type)
  if (
    !format ||
    (!inbound && format.inboundOnly) ||
    (!inbound &&
      channel === 'instagram' &&
      ['application/pdf', 'audio/ogg'].includes(type)) ||
    !format.match(bytes)
  ) {
    throw new MediaError('Unsupported or invalid attachment format.', 415)
  }
  const cap = format.kind === 'image' && !inbound ? imageBytes : maximumBytes
  if (bytes.length > cap) throw new MediaError('Attachment is too large.', 413)
  return { type, extension: format.extension, kind: format.kind, bytes }
}

export function trustedMediaUrl(input: string, channel: Channel) {
  const url = new URL(input)
  const allowed =
    channel === 'whatsapp'
      ? url.hostname === 'lookaside.fbsbx.com'
      : ['fbcdn.net', 'cdninstagram.com', 'fbsbx.com'].some(
          host => url.hostname === host || url.hostname.endsWith('.' + host)
        )
  if (
    !allowed ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port
  ) {
    throw new MediaError('Unrecognized attachment source.', 415)
  }
  return url.href
}

const providerError = () =>
  new MediaError(
    'The messaging service did not confirm this attachment. Check the conversation before retrying.',
    502
  )

async function callGraph(
  transport: typeof fetch,
  endpoint: string,
  accessToken: string,
  body?: FormData | object,
  direct = false
) {
  const multipart = body instanceof FormData
  const result = await transport(
    (direct ? instagramGraph : graph) + '/' + endpoint,
    {
      headers: {
        Authorization: 'Bearer ' + accessToken,
        ...(body && !multipart ? { 'Content-Type': 'application/json' } : {})
      },
      method: body ? 'POST' : 'GET',
      body: multipart ? body : body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
      cache: 'no-store',
      redirect: 'error'
    }
  )
  if (!result.ok) throw providerError()
  return result.json()
}

export async function sendMedia(
  channel: Channel,
  account: Credentials,
  media: Media,
  transport: typeof fetch = fetch
): Promise<MediaRef> {
  const { sender, recipient, accessToken } = account
  if (!/^\d+$/.test(sender)) throw providerError()
  const file = new Blob([new Uint8Array(media.bytes)], { type: media.type })
  const name = 'attachment.' + media.extension
  const form = new FormData()
  if (channel === 'whatsapp') {
    form.append('messaging_product', 'whatsapp')
    form.append('type', media.type)
    form.append('file', file, name)
    const { id } = await callGraph(
      transport,
      sender + '/media',
      accessToken,
      form
    )
    if (typeof id !== 'string' || !/^\d+$/.test(id)) throw providerError()
    const sent = await callGraph(transport, sender + '/messages', accessToken, {
      messaging_product: 'whatsapp',
      to: recipient,
      type: media.kind,
      [media.kind]: {
        id,
        ...(media.kind === 'document' ? { filename: name } : {})
      }
    })
    const messageId = sent?.messages?.[0]?.id
    if (!messageId || typeof messageId !== 'string') throw providerError()
    return { messageId, ref: id }
  }

  form.append('platform', 'INSTAGRAM')
  form.append('message', JSON.stringify({ attachment: { type: media.kind } }))
  form.append('filedata', file, name)
  const { attachment_id } = await callGraph(
    transport,
    sender + '/message_attachments',
    accessToken,
    form,
    account.direct
  )
  if (typeof attachment_id !== 'string' || !attachment_id) throw providerError()
  const result = await callGraph(
    transport,
    sender + '/messages',
    accessToken,
    {
      recipient: { id: recipient },
      message: { attachment: { type: media.kind, payload: { attachment_id } } }
    },
    account.direct
  )
  if (typeof result.message_id !== 'string' || !result.message_id)
    throw providerError()
  return { messageId: result.message_id, ref: attachment_id }
}

async function download(
  transport: typeof fetch,
  channel: Channel,
  address: string,
  auth?: { token: string; mime: string }
) {
  const safe = trustedMediaUrl(address, channel)
  const response = await transport(safe, {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(25_000),
    ...(auth ? { headers: { Authorization: 'Bearer ' + auth.token } } : {})
  })
  if (!response.ok)
    throw new MediaError('Attachment expired or unavailable.', 410)
  const bytes = await readBounded(response, maximumBytes)
  return classify(
    bytes,
    auth?.mime || response.headers.get('content-type') || '',
    channel,
    true
  )
}

export async function fetchMedia(
  channel: Channel,
  account: Credentials,
  media: MediaRef,
  transport: typeof fetch = fetch
): Promise<Media> {
  const { sender, accessToken } = account
  if (channel === 'whatsapp') {
    if (!/^\d+$/.test(media.ref) || !/^\d+$/.test(sender)) throw providerError()
    const info = await callGraph(
      transport,
      media.ref + '?phone_number_id=' + sender,
      accessToken
    )
    return download(transport, channel, info.url, {
      token: accessToken,
      mime: info.mime_type
    })
  }

  // Instagram webhook URLs can expire. Sent attachments have a provider ID
  // instead of a URL. Ask the page for the attachment of this exact message.
  if (media.ref.startsWith('https://')) {
    try {
      return await download(transport, channel, media.ref)
    } catch (error) {
      if (!(error instanceof MediaError) || error.status !== 410) throw error
    }
  }
  if (!media.messageId || /^\.{1,2}$/.test(media.messageId))
    throw providerError()
  const result = await callGraph(
    transport,
    encodeURIComponent(media.messageId) + '?fields=attachments',
    accessToken,
    undefined,
    account.direct
  )
  const item = result.attachments?.data?.[0]
  const address =
    item?.image_data?.url ||
    item?.video_data?.url ||
    item?.audio_data?.url ||
    item?.file_url
  if (typeof address !== 'string')
    throw new MediaError('Attachment expired or unavailable.', 410)
  return download(transport, channel, address)
}
