import test from 'node:test'
import assert from 'node:assert/strict'
import { createApi } from '../api.ts'
import { loadMessages } from './model.ts'
import { attachment, download, upload } from './media.ts'

test('limits uploads by channel, supports typed phone recordings and rejects unknown or empty files', () => {
  assert.equal(attachment('whatsapp', 'audio/x-m4a', 218).type, 'audio/mp4')
  assert.equal(attachment('instagram', 'image/jpeg', 100).extension, 'jpg')
  assert.equal(
    attachment('whatsapp', 'application/pdf', 16_000_000).type,
    'application/pdf'
  )
  assert.throws(() => attachment('instagram', 'application/pdf', 300))
  assert.throws(() => attachment('instagram', 'image/svg+xml', 1))
  assert.throws(() => attachment('whatsapp', 'video/mp4', 0))
  assert.throws(() => attachment('whatsapp', 'image/jpeg', 5_000_001))
  assert.throws(() => attachment('instagram', 'video/mp4', 16_000_001))
})

test('history exposes a preview affordance without persisting a remote CDN address', async () => {
  const result = await loadMessages(
    async <T>() =>
      [
        {
          id: 'a',
          direction: 'inbound',
          type: 'image',
          hasMedia: true,
          mediaUrl: 'https://example.org/remote'
        },
        { id: 'b', direction: 'outbound', type: 'audio', hasMedia: false }
      ] as T,
    '/api/conversations/id'
  )
  assert.equal(result[0].attachment, 'image')
  assert.equal(result[1].attachment, undefined)
  assert.doesNotMatch(JSON.stringify(result), /example.org/)
})

test('media is downloaded through the authenticated conversation route and remains byte-exact', async () => {
  const body = new Uint8Array([255, 0, 218, 215, 128])
  const api = createApi(
    'https://example.org',
    'secret',
    () => {},
    async (url, init) => {
      assert.equal(
        url,
        'https://example.org/api/conversations/id/media?message_id=foo'
      )
      assert.equal(
        new Headers(init.headers).get('Authorization'),
        'Bearer secret'
      )
      assert.equal(init.redirect, 'error')
      return new Response(body, {
        headers: {
          'content-type': 'image/jpeg',
          'content-length': String(body.length)
        }
      })
    }
  )
  const media = await download(api, '/api/conversations/id', 'foo')
  assert.deepEqual(media.bytes, body)
  assert.equal(media.extension, 'jpg')
})

test('replies post only local file bytes with their validated MIME type', async () => {
  let count = 0
  const api = createApi(
    'https://example.org',
    'secret',
    () => {},
    async (url, init) => {
      count++
      assert.equal(url, 'https://example.org/api/conversations/id/media')
      assert.equal(init.method, 'POST')
      assert.equal(new Headers(init.headers).get('content-type'), 'audio/mp4')
      assert.ok(init.body instanceof ArrayBuffer)
      return Response.json({ id: 'ok' }, { status: 201 })
    }
  )
  await upload(
    api,
    '/api/conversations/id',
    'whatsapp',
    'audio/x-m4a',
    new ArrayBuffer(10)
  )
  await assert.rejects(
    upload(
      api,
      '/api/conversations/id',
      'instagram',
      'application/pdf',
      new ArrayBuffer(10)
    )
  )
  assert.equal(count, 1)
})
