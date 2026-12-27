import {
  test,
  expect,
  request,
  type APIRequestContext,
  type Page
} from '@playwright/test'
import { BASE_URL, STORAGE_STATE, OUTSIDER_STATE } from '../constants.ts'

// The mobile device starts with no cookies. Keep the browser session separate
// so an accidental fallback to the web cookie cannot hide a broken bearer flow.
test.use({
  storageState: STORAGE_STATE,
  trace: 'off',
  video: 'off',
  screenshot: 'off'
})

// New request contexts inherit the storageState above unless they override it.
const signedOut = { cookies: [], origins: [] }
const client = { client_id: 'vibesboard-mobile' }
const workspacePath = '/api/mobile/v1/workspaces'

async function enterDeviceCode(phone: APIRequestContext, page: Page) {
  const issued = await phone.post('/api/auth/device/code', { data: client })
  expect(issued.ok()).toBe(true)
  const grant = await issued.json()
  expect(grant.user_code).toBeTruthy()
  expect(new URL(grant.verification_uri, BASE_URL).pathname).toBe(
    '/mobile-access'
  )
  await page.goto(
    '/mobile-access?user_code=' + encodeURIComponent(grant.user_code)
  )
  const input = page.getByLabel('Device code')
  // An unsolicited link must not prefill the form or approve access automatically.
  await expect(input).toHaveValue('')
  await input.fill(grant.user_code)
  await page.getByRole('button', { name: 'Check code' }).click()
  await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled()
  return {
    ...client,
    device_code: grant.device_code,
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
  }
}

test('approves a phone, scopes workspace access and revokes only that session', async ({
  page
}) => {
  const phone = await request.newContext({
    baseURL: BASE_URL,
    storageState: signedOut
  })
  const api = await request.newContext({
    baseURL: BASE_URL,
    storageState: signedOut
  })
  const outsider = await request.newContext({
    baseURL: BASE_URL,
    storageState: OUTSIDER_STATE
  })
  try {
    expect((await phone.get(workspacePath)).status()).toBe(401)
    const data = await enterDeviceCode(phone, page)
    await page.getByRole('button', { name: 'Approve' }).click()
    await expect(
      page.getByRole('link', { name: 'Open Vibesboard' })
    ).toHaveAttribute('href', 'vibesboard://access')
    const token = await phone.post('/api/auth/device/token', { data })
    expect(token.ok()).toBe(true)
    const { access_token } = await token.json()
    expect(Boolean(access_token)).toBe(true)
    const headers = { Authorization: 'Bearer ' + access_token }
    const response = await api.get(workspacePath, { headers })
    expect(response.ok()).toBe(true)
    const { workspaces } = await response.json()
    expect(workspaces.length).toBeGreaterThan(0)
    const query = '?tenant_id=' + workspaces[0].id
    expect(
      (await api.get('/api/booking-enquiries' + query, { headers })).ok()
    ).toBe(true)
    for (const endpoint of [
      '/api/booking-enquiries',
      '/api/notifications',
      '/api/mobile/v1/bookings',
      '/api/data/connections',
      '/api/tenants/llm-configs',
      '/api/tenants/llm-configs/tasks'
    ]) {
      expect((await outsider.get(endpoint + query)).status()).toBe(403)
    }
    for(const path of ['/api/whatsapp-inbox/auth/api-key','/api/instagram-inbox/auth/byoa']){
      expect((await outsider.post(path+query,{data:{}})).status()).toBe(403)
    }
    expect(
      (await api.post('/api/auth/sign-out', { headers, data: {} })).ok()
    ).toBe(true)
    expect((await api.get(workspacePath, { headers })).status()).toBe(401)
    expect((await page.request.get(workspacePath)).ok()).toBe(true)
  } finally {
    await phone.dispose()
    await api.dispose()
    await outsider.dispose()
  }
})

test('rejects unknown clients and does not issue a session for a denied code', async ({
  page
}) => {
  const phone = await request.newContext({
    baseURL: BASE_URL,
    storageState: signedOut
  })
  try {
    const unknown = await phone.post('/api/auth/device/code', {
      data: { client_id: 'unregistered' }
    })
    expect(unknown.ok()).toBe(false)
    const data = await enterDeviceCode(phone, page)
    await page.getByRole('button', { name: 'Deny' }).click()
    await expect(page.getByText('Access denied', { exact: true })).toBeVisible()
    const token = await phone.post('/api/auth/device/token', { data })
    expect(token.ok()).toBe(false)
    expect((await token.json()).error).toBe('access_denied')
    expect((await phone.get(workspacePath)).status()).toBe(401)
  } finally {
    await phone.dispose()
  }
})
