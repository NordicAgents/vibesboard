import type { PlaywrightTestConfig } from '@playwright/test'
import base from './playwright.config.ts'
const [mock, app] = [base.webServer ?? []].flat()
const config: PlaywrightTestConfig = {
  ...base,
  globalSetup: undefined,
  testDir: './e2e/otp',
  testIgnore: [],
  reporter: 'list',
  use: { ...base.use, trace: 'off', screenshot: 'off' },
  webServer: [
    mock,
    { ...app, env: { ...app.env, AUTH_MODE: 'otp', EMAIL_PROVIDER: 'mailpit' } }
  ]
}
export default config
