import { describe, it, expect } from 'vitest'

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000'

// Hits a live Next dev server with an authenticated cookie. Skipped by default;
// a later Playwright phase covers live flows. Enable by exporting
// TEST_LIVE_SERVER TEST_AUTH_COOKIE and TEST_AGENT_ID.
describe.skipIf(
  !process.env.TEST_LIVE_SERVER ||
    !process.env.TEST_AUTH_COOKIE ||
    !process.env.TEST_AGENT_ID
)('live streaming routes', () => {
  it('POST /api/agents/[id]/chat streams a response', async () => {
    const res = await fetch(
      `${BASE_URL}/api/agents/${process.env.TEST_AGENT_ID}/chat`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: BASE_URL,
          Cookie: process.env.TEST_AUTH_COOKIE as string
        },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] })
      }
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/plain')
    expect(res.headers.get('x-conversation-id')).toBeTruthy()
    expect((await res.text()).trim().length).toBeGreaterThan(0)
  })
})
