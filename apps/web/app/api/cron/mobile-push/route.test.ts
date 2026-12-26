import { createHash } from 'node:crypto'
import { it, vi, expect, afterEach } from 'vitest'
const run = vi.hoisted(() => vi.fn())
vi.mock('@vibesboard/agents/mobile-alerts', () => ({ runMobileAlerts: run }))
import { POST } from './route'

const key = 'a'.repeat(64)
function request(value = '') {
  return new Request('https://example.org/api/cron/mobile-push', {
    method: 'POST',
    headers: { 'x-push-worker-token': value }
  })
}
function configure() {
  vi.stubEnv('MOBILE_PUSH_ENABLED', 'true')
  vi.stubEnv(
    'MOBILE_PUSH_WORKER_SHA256',
    createHash('sha256').update(key).digest('hex')
  )
}
afterEach(() => {
  vi.unstubAllEnvs()
  run.mockReset()
})
it('does not invoke the privileged worker with an absent or incorrect secret', async () => {
  configure()
  expect((await POST(request())).status).toBe(401)
  expect((await POST(request('b'.repeat(64)))).status).toBe(401)
  vi.stubEnv('MOBILE_PUSH_WORKER_SHA256', '')
  expect((await POST(request(key))).status).toBe(401)
  expect(run).not.toHaveBeenCalled()
})
it('accepts the independent worker token and honors the kill switch', async () => {
  configure()
  run.mockResolvedValueOnce({ processed: 4 })
  expect(await (await POST(request(key))).json()).toEqual({ processed: 4 })
  vi.stubEnv('MOBILE_PUSH_ENABLED', 'false')
  expect((await POST(request(key))).status).toBe(204)
  expect(run).toHaveBeenCalledTimes(1)
})
it('keeps worker and provider failures out of scheduler responses', async () => {
  configure()
  run.mockRejectedValueOnce(new Error('sensitive error'))
  const response = await POST(request(key))
  expect(response.status).toBe(503)
  expect(await response.text()).not.toContain('sensitive')
})
