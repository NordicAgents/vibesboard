import { test, expect } from '@playwright/test'

test('email codes create a session and preserve the original destination', async ({
  page,
  request
}) => {
  const email = 'otp-' + Date.now() + '@example.org'
  const inbox =
    'http://127.0.0.1:' + (process.env.MAILPIT_HTTP_PORT || 8025) + '/api/v1'
  expect(await (await request.get('/api/auth/mode')).json()).toEqual({
    mode: 'otp',
    emailDelivery: true
  })
  await page.goto('/sign-up?redirectedFrom=/agents')
  await expect(page.locator('input[type=password]')).toHaveCount(0)
  await page.getByLabel('Email address').fill(email)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  const field = page.getByLabel('Six-digit code')
  await expect(field).toBeVisible()
  await expect(page.getByRole('button', { name: /Resend/ })).toBeDisabled()
  const messages = await (
    await request.get(
      inbox + '/search?query=' + encodeURIComponent('to:' + email)
    )
  ).json()
  const mail = await (
    await request.get(inbox + '/message/' + messages.messages[0].ID)
  ).json()
  const code = mail.Text.match(/\b\d{6}\b/)[0]
  await field.fill(code)
  await page.getByRole('button', { name: 'Verify and continue' }).click()
  await page.waitForURL(url => url.pathname === '/agents')
  await expect(
    page.locator('a[href="/agents/create-chat"]').first()
  ).toBeVisible()
  expect(
    await page.evaluate(
      async () =>
        (await (await fetch('/api/auth/get-session')).json())?.user?.email
    )
  ).toBe(email)
})
