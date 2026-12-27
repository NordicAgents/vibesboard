import { describe, expect, it, vi } from 'vitest'
import { checkDevice, decideDevice } from './approval'

describe('mobile connection approval', () => {
  it('claims the code in the current web session before asking for approval', async () => {
    const transport = vi.fn().mockResolvedValue(
      Response.json({
        user_code: 'ABCD1234',
        client_id: 'vibesboard-mobile',
        status: 'pending'
      })
    )
    expect(await checkDevice(' abcd-1234 ', transport)).toBe('ABCD1234')
    expect(transport).toHaveBeenCalledWith(
      '/api/auth/device?user_code=ABCD1234',
      {
        cache: 'no-store',
        credentials: 'same-origin'
      }
    )
  })

  it.each(['ABCD', 'ABCD&1234', '1234 56789', ''])(
    'rejects malformed input %s locally',
    async code => {
      const transport = vi.fn()
      await expect(checkDevice(code, transport)).rejects.toThrow()
      expect(transport).not.toHaveBeenCalled()
    }
  )

  it.each([
    {},
    { status: 'pending' },
    { client_id: 'unknown' },
    { client_id: 'vibesboard-mobile', user_code: 'BAD12345' },
    { client_id: 'vibesboard-mobile', status: 'denied' },
    { client_id: 'vibesboard-mobile', scope: 'extra' }
  ])(
    'rejects unexpected, mismatched, claimed or inactive requests',
    async response => {
      const transport = vi.fn().mockResolvedValue(Response.json(response))
      await expect(checkDevice('ABCD1234', transport)).rejects.toThrow()
    }
  )

  it.each(['approve', 'deny'] as const)(
    'sends an explicit %s decision without query parameters',
    async decision => {
      const transport = vi
        .fn()
        .mockResolvedValue(Response.json({ success: true }))
      await decideDevice('ABCD1234', decision, transport)
      expect(transport).toHaveBeenCalledWith('/api/auth/device/' + decision, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userCode: 'ABCD1234' })
      })
    }
  )

  it('never displays success after an expired session', async () => {
    const transport = vi
      .fn()
      .mockResolvedValue(new Response('', { status: 401 }))
    await expect(
      decideDevice('ABCD1234', 'approve', transport)
    ).rejects.toThrow()
  })
})
