/**
 * Self-host mode E2E: the same local stack as the deep suite, with the platform
 * switch off. Needs the same secrets (see docs/local-e2e.md).
 *
 * Run: bun run test:e2e:selfhost
 */
import type { PlaywrightTestConfig } from '@playwright/test'
import local from './playwright.local.config.ts'

const [mockServer, appServer] = [local.webServer ?? []].flat()

const config: PlaywrightTestConfig = {
  ...local,
  testDir: './e2e/selfhost',
  // Each spec creates its own accounts, so no shared cookie jars are needed.
  globalSetup: undefined,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report-selfhost', open: 'never' }]
  ],
  webServer: [
    mockServer,
    {
      ...appServer,
      env: { ...appServer.env, VIBESBOARD_MULTI_TENANT: 'false' }
    }
  ]
}

export default config
