import { describe, expect, it, vi } from 'vitest'
import {
  classify,
  fetchMedia,
  readBounded,
  sendMedia,
  trustedMediaUrl
} from './inbox-media'

const jpeg = Buffer.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70])
const image = {
  bytes: jpeg,
  type: 'image/jpeg',
  kind: 'image',
  extension: 'jpg'
} as const
const meta = { accessToken: 'token', recipient: '1234', sender: '12345' }

describe('inbox media', () => {
  it('validates content, type, size and channel before uploading', () => {
    expect(classify(jpeg, 'image/jpeg', 'whatsapp')).toEqual(image)
    expect(() =>
      classify(Buffer.from('<html>'), 'image/jpeg', 'whatsapp')
    ).toThrow()
    expect(() =>
      classify(Buffer.from('%PDF-1.4'), 'application/pdf', 'instagram')
    ).toThrow()
    expect(() => classify(jpeg, 'application/pdf', 'whatsapp')).toThrow()
    expect(() =>
      classify(
        Buffer.concat([jpeg, Buffer.alloc(5_000_000)]),
        'image/jpeg',
        'whatsapp'
      )
    ).toThrow()
  })
  it('enforces a hard cutoff without trusting the content-length header', async () => {
    await expect(readBounded(new Response(jpeg), 4)).rejects.toThrow()
    await expect(readBounded(new Response(jpeg), 10)).resolves.toEqual(jpeg)
  })
  it('blocks untrusted attachment hosts, lookalike suffixes and credentials', () => {
    for (const url of [
      'http://lookaside.fbsbx.com/a',
      'https://fbcdn.net.evil.test/a',
      'https://lookaside.fbsbx.com@evil.test',
      'https://x.fbcdn.net:9000',
      'https://127.0.0.1',
      'https://evilfbcdn.net'
    ]) {
      expect(() => trustedMediaUrl(url, 'instagram')).toThrow()
    }
    expect(() =>
      trustedMediaUrl('https://scontent.xx.fbcdn.net/a', 'whatsapp')
    ).toThrow()
  })
  it('scopes WhatsApp lookup by phone number and authorizes only the download host', async () => {
    const transport = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          url: 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?x=1',
          mime_type: 'image/jpeg'
        })
      )
      .mockResolvedValueOnce(new Response(jpeg))
    const result = await fetchMedia(
      'whatsapp',
      meta,
      { ref: '788', messageId: 'wamid.1' },
      transport
    )
    expect(result).toEqual(image)
    expect(transport.mock.calls[0][0]).toContain('/788?phone_number_id=12345')
    expect(transport.mock.calls[1][1].headers.Authorization).toBe(
      'Bearer token'
    )
    expect(transport.mock.calls[1][1].redirect).toBe('error')
  })
  it('does not send a page access token to remote Instagram media', async () => {
    const transport = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } })
      )
    await fetchMedia(
      'instagram',
      meta,
      { ref: 'https://scontent.xx.fbcdn.net/photo', messageId: 'ig.1' },
      transport
    )
    expect(transport.mock.calls[0][1].headers?.Authorization).toBeUndefined()
    expect(transport.mock.calls[0][1].redirect).toBe('error')
  })
  it('refreshes an expired Instagram attachment through its own message', async () => {
    const transport = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(
        Response.json({
          attachments: {
            data: [{ image_data: { url: 'https://cdninstagram.com/2' } }]
          }
        })
      )
      .mockResolvedValueOnce(
        new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } })
      )
    const result = await fetchMedia(
      'instagram',
      meta,
      { ref: 'https://cdninstagram.com/1', messageId: 'ig.2' },
      transport
    )
    expect(result).toEqual(image)
    expect(transport.mock.calls[1][0]).toContain('/ig.2?fields=attachments')
  })
  it.each(['whatsapp', 'instagram'] as const)(
    'uploads and sends a %s attachment with the provider id',
    async channel => {
      const transport = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ id: '1', attachment_id: '2' }))
        .mockResolvedValueOnce(
          Response.json({ messages: [{ id: 'wamid' }], message_id: 'ig.mid' })
        )
      const sent = await sendMedia(channel, meta, image, transport)
      const body = JSON.parse(transport.mock.calls[1][1].body)
      expect(transport.mock.calls[0][1].body).toBeInstanceOf(FormData)
      if (channel === 'whatsapp') {
        expect(body).toMatchObject({
          messaging_product: 'whatsapp',
          to: '1234',
          image: { id: '1' }
        })
        expect(sent).toEqual({ messageId: 'wamid', ref: '1' })
      } else {
        expect(body).toMatchObject({
          recipient: { id: '1234' },
          message: {
            attachment: { type: 'image', payload: { attachment_id: '2' } }
          }
        })
        expect(sent).toEqual({ messageId: 'ig.mid', ref: '2' })
      }
    }
  )
})
