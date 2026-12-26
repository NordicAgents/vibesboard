import type { Api } from '../api'
import type { Channel } from './model'

const extensions = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['audio/mp4', 'm4a'],
  ['audio/aac', 'aac'],
  ['audio/mpeg', 'mp3'],
  ['audio/ogg', 'ogg'],
  ['video/mp4', 'mp4'],
  ['application/pdf', 'pdf']
])

export function allowedTypes(channel: Channel) {
  return [...extensions.keys()].filter(
    type =>
      channel === 'whatsapp' || !['application/pdf', 'audio/ogg'].includes(type)
  )
}

export function attachment(channel: Channel, mime: string, size: number) {
  const type = ['audio/x-m4a', 'audio/m4a'].includes(mime) ? 'audio/mp4' : mime
  const extension = extensions.get(type)
  if (!extension || !allowedTypes(channel).includes(type))
    throw new Error('Choose a supported file format.')
  const limit = type.startsWith('image/') ? 5 : 16
  if (!Number.isSafeInteger(size) || size < 1 || size > limit * 1_000_000)
    throw new Error('Choose a non-empty file up to ' + limit + ' MB.')
  return { type, extension }
}

export async function upload(
  api: Api,
  path: string,
  channel: Channel,
  mime: string,
  data: ArrayBuffer
) {
  const { type } = attachment(channel, mime, data.byteLength)
  return api<{ id: string }>(path + '/media', {
    method: 'POST',
    headers: { 'Content-Type': type },
    body: data
  })
}

export async function download(
  api: Api,
  path: string,
  messageId: string,
  signal?: AbortSignal
) {
  const { type, bytes } = await api<{ type: string; bytes: Uint8Array }>(
    path + '/media?message_id=' + encodeURIComponent(messageId),
    { signal },
    'bytes'
  )
  const extension =
    type === 'image/gif'
      ? 'gif'
      : type === 'image/webp'
        ? 'webp'
        : extensions.get(type)
  if (!extension) throw new Error('This attachment cannot be previewed.')
  return { type, bytes, extension }
}
