/**
 * Section 17 — Basic chat keeps working
 *
 * Each test is a fault that was reproduced by hand: a returning visitor wiped
 * their previous chat, a browser that blocks cookies could not send a second
 * message, a long answer ended the chat, and a provider error looked like an
 * empty reply. The last ones cover the active workspace and phone layout.
 */
import {
  test,
  expect,
  request as playwrightRequest,
  type APIRequestContext
} from '@playwright/test'
import { BASE_URL, OUTSIDER_STATE, STORAGE_STATE } from '../constants.ts'

const RUN = Date.now()
const NAME = `Reliable ${RUN}`
const SECRET = `SECRET-instructions-${RUN}`
const REPLY = 'This is a deterministic E2E stubbed reply'

let owner: APIRequestContext
let agentId = ''
let tenantId = ''

const visitorContext = () => playwrightRequest.newContext({ baseURL: BASE_URL })

test.beforeAll(async () => {
  test.setTimeout(120_000)
  owner = await playwrightRequest.newContext({
    baseURL: BASE_URL,
    storageState: STORAGE_STATE
  })
  tenantId = (await (await owner.get('/api/user/active-tenant')).json())
    .tenant_id
  const res = await owner.post('/api/agents', {
    data: { name: NAME, instructions: SECRET, allowAnonymous: true }
  })
  const { agent } = await res.json()
  agentId = agent.id
  // Owners hear about finished chats without finding a setting first.
  expect(agent.notificationConfig).toMatchObject({ enabled: true })
})

test.afterAll(async () => {
  if (agentId) await owner.delete(`/api/agents/${agentId}`)
  await owner.dispose()
})

const send = (
  visitor: APIRequestContext,
  data: Record<string, unknown>,
  headers: Record<string, string> = {}
) =>
  visitor.post(`/api/public/agents/${agentId}/chat`, {
    data,
    headers,
    timeout: 60_000
  })
const say = (content: string) => ({ messages: [{ role: 'user', content }] })
const savedText = async (conversationId: string) => {
  const res = await owner.get(
    `/api/agents/${agentId}/conversations/${conversationId}`
  )
  expect(res.status()).toBe(200)
  return res.text()
}

test('a returning visitor starts a new chat and keeps the old one', async () => {
  const visitor = await visitorContext()
  const first = await send(visitor, say('I am Anna, 070 123'))
  await first.text()
  const second = await send(visitor, say('hello again'))
  await second.text()
  const [a, b] = [first, second].map(r => r.headers()['x-conversation-id'])
  expect(a).toBeTruthy()
  expect(b).not.toBe(a)
  expect(await savedText(a)).toContain('I am Anna, 070 123')
  await visitor.dispose()
})

test('an embedded chat continues when the browser blocks cookies', async () => {
  // A new context per request is a browser that never stores our cookie.
  const one = await visitorContext()
  const first = await send(one, { ...say('first'), embed: true })
  expect(first.status()).toBe(200)
  const conversationId = first.headers()['x-conversation-id']
  const token = first.headers()['x-visitor-token']
  expect(token).toBeTruthy()

  const two = await visitorContext()
  const next = { ...say('second'), embed: true, conversationId }
  const withToken = await send(two, next, { 'x-visitor-token': token })
  expect(withToken.status()).toBe(200)
  await withToken.text()
  expect(await savedText(conversationId)).toContain('second')

  // Knowing a conversation id is not enough to join it.
  const stranger = await visitorContext()
  expect((await send(stranger, next)).status()).not.toBe(200)
  await Promise.all([one.dispose(), two.dispose(), stranger.dispose()])
})

test('a long answer in the history does not end the chat', async () => {
  const visitor = await visitorContext()
  const res = await send(visitor, {
    messages: [
      { role: 'user', content: 'tell me everything' },
      { role: 'assistant', content: 'x'.repeat(9_000) },
      { role: 'user', content: 'thanks, and prices?' }
    ]
  })
  expect(res.status()).toBe(200)
  const tooLong = await send(visitor, say('y'.repeat(5_000)))
  expect(tooLong.status()).toBe(400)
  expect((await tooLong.json()).message).toContain('too long')
  await visitor.dispose()
})

test('a provider failure is shown, and trying again continues the chat', async ({
  browser
}) => {
  const page = await (await browser.newContext()).newPage()
  await page.goto(`/widget/${agentId}?embed=true`)
  const question = `Are you open? E2E_FAIL_ONCE_${RUN}`
  await page.getByTestId('chat-input').fill(question)
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(
    page.getByText('The agent could not respond just now. Please try again.')
  ).toBeVisible()
  // Simulate a third-party iframe where cookies do not survive the first turn.
  await page.context().clearCookies()
  const retry = page.waitForRequest(
    r => r.url().endsWith('/chat') && r.method() === 'POST'
  )
  await page.getByRole('button', { name: 'Try again' }).click()
  expect((await retry).headers()['x-visitor-token']).toBeTruthy()
  await expect(page.getByText(REPLY).first()).toBeVisible()
  await expect(page.getByText(question)).toHaveCount(1)
  await page.context().close()
})

test('the active workspace is always one the user belongs to', async () => {
  const outsider = await playwrightRequest.newContext({
    baseURL: BASE_URL,
    storageState: OUTSIDER_STATE
  })
  const res = await outsider.get('/agents/create-chat', {
    headers: {
      cookie: [
        ...(await outsider.storageState()).cookies
          .filter(c => c.name !== 'active_tenant_id')
          .map(c => `${c.name}=${c.value}`),
        `active_tenant_id=${tenantId}`
      ].join('; ')
    },
    timeout: 60_000
  })
  expect(res.status()).toBe(200)
  const html = await res.text()
  expect(html).toContain('E2E Outsider')
  expect(html).not.toContain(NAME)
  expect(html).not.toContain(SECRET)
  await outsider.dispose()
})

test('on a phone the widget button does not cover the chat', async ({
  browser
}) => {
  const page = await (
    await browser.newContext({ viewport: { width: 375, height: 740 } })
  ).newPage()
  await page.route('**/widget-host', route =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'Referrer-Policy': 'no-referrer' },
      body: `<body><script src="${BASE_URL}/widget/embed.js" data-agent-id="${agentId}"></script></body>`
    })
  )
  await page.goto('/widget-host')
  const bubble = page.locator('.va-widget-bubble')
  await bubble.click()
  const chat = page.frameLocator('iframe[title="Chat Widget"]')
  await chat.getByTestId('chat-input').fill('hello')
  await expect(bubble).toBeHidden()
  await chat.getByRole('button', { name: 'Send message' }).click()
  await expect(chat.getByText(REPLY).first()).toBeVisible()
  await chat.getByRole('button', { name: 'Close chat' }).click()
  const confirmation = chat.getByRole('alertdialog')
  await expect(confirmation).toBeVisible()
  await expect(bubble).toBeHidden()
  await confirmation.getByRole('button', { name: 'End chat' }).click()
  await expect(bubble).toBeVisible()
  await page.context().close()
})

test('text typed before the widget finishes loading is kept', async ({
  page
}) => {
  let finishLoading = () => {}
  const held = new Promise<void>(resolve => (finishLoading = resolve))
  await page.route('**/_next/static/**', async route => {
    if (route.request().resourceType() === 'script') await held
    await route.continue()
  })
  await page.goto(`/widget/${agentId}?embed=true&theme=light`, {
    waitUntil: 'commit'
  })
  await page.getByTestId('chat-input').fill('hello')
  finishLoading()
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByText(REPLY).first()).toBeVisible()
})
