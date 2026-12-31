/**
 * Self-host mode (VIBESBOARD_MULTI_TENANT off): no platform administration, and
 * an owner's own workspace is a full one — teammates, branding and features.
 *
 * Every run creates fresh accounts, so nothing depends on leftover state.
 */
import {
  test,
  expect,
  request as playwrightRequest,
  type Browser,
  type BrowserContext,
  type Page
} from '@playwright/test'
import postgres from 'postgres'
import { BASE_URL } from '../constants.ts'

const MIGRATE_URL =
  process.env.DATABASE_MIGRATE_URL ??
  'postgres://vibesboard_migrate:vibesboard_migrate@localhost:5434/vibesboard_dev'

const RUN = Date.now()
const PASSWORD = 'SelfHost-Pass-123!'

type State = Awaited<ReturnType<BrowserContext['storageState']>>

interface Account {
  email: string
  state: State
}

async function query<T>(
  run: (sql: ReturnType<typeof postgres>) => Promise<T>
): Promise<T> {
  const sql = postgres(MIGRATE_URL, { max: 1, prepare: false })
  try {
    return await run(sql)
  } finally {
    await sql.end({ timeout: 1 })
  }
}

/** Sign up, verify straight in the database, and sign in. */
async function createAccount(name: string): Promise<Account> {
  const email = `selfhost-${name}-${RUN}@vibesboard.local`
  const api = await playwrightRequest.newContext({
    baseURL: BASE_URL,
    extraHTTPHeaders: { Origin: BASE_URL }
  })
  try {
    const signUp = await api.post('/api/auth/sign-up/email', {
      data: { email, password: PASSWORD, name: `Selfhost ${name}` }
    })
    expect(signUp.status(), 'sign-up').toBe(200)
    await query(
      sql => sql`UPDATE users SET email_verified = true WHERE email = ${email}`
    )
    const signIn = await api.post('/api/auth/sign-in/email', {
      data: { email, password: PASSWORD }
    })
    expect(signIn.status(), 'sign-in').toBe(200)
    return { email, state: await api.storageState() }
  } finally {
    await api.dispose()
  }
}

async function open(browser: Browser, account?: Account) {
  const context = await browser.newContext({
    baseURL: BASE_URL,
    storageState: account?.state ?? { cookies: [], origins: [] }
  })
  return { context, page: await context.newPage() }
}

async function activeWorkspace(page: Page): Promise<string> {
  const res = await page.request.get('/api/user/active-tenant')
  expect(res.status()).toBe(200)
  return (await res.json()).tenant_id
}

/** The workspace's own accent colour, or '' while it has the standard look. */
function brandColour(page: Page) {
  return page.evaluate(() =>
    document.body.style.getPropertyValue('--accent-orange').toLowerCase()
  )
}

test.describe('Self-host: platform administration is hidden', () => {
  let admin: Account

  // Even an account flagged as super admin must find nothing here.
  test.beforeAll(async () => {
    admin = await createAccount('superadmin')
    await query(
      sql =>
        sql`UPDATE users SET is_super_admin = true WHERE email = ${admin.email}`
    )
  })

  test.afterAll(async () => {
    await query(
      sql =>
        sql`UPDATE users SET is_super_admin = false WHERE email = ${admin.email}`
    )
  })

  test('the admin pages and APIs do not exist', async ({ browser }) => {
    const { context, page } = await open(browser, admin)

    for (const path of ['/admin', '/admin/tenants', '/admin/branding']) {
      const res = await page.goto(path)
      expect(res?.status(), path).toBe(404)
    }

    const tenants = await page.request.get('/api/admin/tenants')
    expect(tenants.status(), 'GET /api/admin/tenants').toBe(404)

    const createTeam = await page.request.post('/api/tenants/create-team', {
      data: { name: `Extra ${RUN}` },
      headers: { Origin: BASE_URL }
    })
    expect(createTeam.status(), 'POST /api/tenants/create-team').toBe(404)

    await context.close()
  })

  test('the menu offers no super admin or extra workspaces', async ({
    browser
  }) => {
    const { context, page } = await open(browser, admin)

    await page.goto('/settings/tenant')
    await page.getByRole('button', { name: 'User Settings' }).click()
    await expect(
      page.getByRole('menuitem', { name: 'Workspace settings' })
    ).toBeVisible()
    await expect(
      page.getByRole('menuitem', { name: 'Super Admin' })
    ).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(page.getByText('Create workspace')).toHaveCount(0)

    await context.close()
  })
})

test.describe('Self-host: the owner invites a teammate', () => {
  let owner: Account
  let teammate: Account

  test.beforeAll(async () => {
    owner = await createAccount('owner')
    teammate = await createAccount('teammate')
  })

  test('invite, accept, share the agents, change role and remove', async ({
    browser
  }) => {
    const ownerSide = await open(browser, owner)
    const workspace = await activeWorkspace(ownerSide.page)

    const agentName = `Front desk ${RUN}`
    const created = await ownerSide.page.request.post('/api/agents', {
      data: {
        name: agentName,
        instructions: 'Answer questions about our opening hours.'
      },
      headers: { Origin: BASE_URL }
    })
    expect(created.status(), 'POST /api/agents').toBe(200)

    await ownerSide.page.goto('/settings/tenant/team')
    await ownerSide.page.getByRole('button', { name: 'Invite Member' }).click()
    await ownerSide.page.getByLabel('Email Address').fill(teammate.email)
    const sent = ownerSide.page.waitForResponse(
      r =>
        r.url().endsWith(`/api/tenants/${workspace}/invitations`) &&
        r.request().method() === 'POST'
    )
    await ownerSide.page
      .getByRole('button', { name: 'Send Invitation' })
      .click()
    const invitation = await sent
    expect(invitation.status()).toBe(201)
    const { inviteUrl } = await invitation.json()
    // No email provider here, so the owner needs the link on screen.
    await expect(ownerSide.page.getByLabel('Invite Link')).toHaveValue(
      inviteUrl
    )

    // Someone who is not signed in is told how to get in.
    const visitor = await open(browser)
    await visitor.page.goto(inviteUrl)
    await expect(
      visitor.page.getByRole('link', { name: 'Create Account' })
    ).toBeVisible()
    await visitor.context.close()

    const teammateSide = await open(browser, teammate)
    await teammateSide.page.goto(inviteUrl)
    await teammateSide.page
      .getByRole('button', { name: 'Accept Invitation' })
      .click()
    await teammateSide.page.waitForURL('**/agents')
    expect(await activeWorkspace(teammateSide.page)).toBe(workspace)
    await expect(teammateSide.page.getByText(agentName).first()).toBeVisible()

    const members = await ownerSide.page.request.get(
      `/api/tenants/${workspace}/users`
    )
    const member = (await members.json()).users.find(
      (u: { email: string }) => u.email === teammate.email
    )
    expect(member?.role).toBe('MEMBER')

    const roleUrl = `/api/tenants/${workspace}/users/${member.user_id}/role`
    const promoted = await ownerSide.page.request.put(roleUrl, {
      data: { role: 'TENANT_ADMIN' },
      headers: { Origin: BASE_URL }
    })
    expect(promoted.status(), 'change role').toBe(200)
    const removed = await ownerSide.page.request.delete(roleUrl, {
      headers: { Origin: BASE_URL }
    })
    expect(removed.ok(), 'remove member').toBe(true)

    const afterRemoval = await teammateSide.page.request.get(
      `/api/tenants/${workspace}/users`
    )
    expect(afterRemoval.status(), 'a removed teammate is locked out').toBe(403)

    await teammateSide.context.close()
    await ownerSide.context.close()
  })
})

test.describe('Self-host: the owner brands their workspace', () => {
  let owner: Account

  test.beforeAll(async () => {
    owner = await createAccount('brand')
  })

  test('standard look, own colour, and back again', async ({ browser }) => {
    const { context, page } = await open(browser, owner)

    await page.goto('/agents')
    expect(await brandColour(page), 'before branding').toBe('')

    await page.goto('/settings/tenant')
    await page.locator('#primary-color').fill('#ff5500')
    await page.getByRole('button', { name: 'Save Changes' }).click()
    await expect(page.getByText('Branding updated successfully')).toBeVisible()

    await page.goto('/agents')
    expect(await brandColour(page), 'after saving').toBe('#ff5500')

    await page.goto('/settings/tenant')
    await page.getByRole('button', { name: 'Reset to Defaults' }).click()
    await expect(
      page.getByText('Branding reset to platform defaults')
    ).toBeVisible()
    // Straight away, without a reload.
    await expect
      .poll(() => brandColour(page), { message: 'right after reset' })
      .toBe('')

    await page.goto('/agents')
    expect(await brandColour(page), 'after reset and reload').toBe('')

    await context.close()
  })

  test('the owner can switch a channel on', async ({ browser }) => {
    const { context, page } = await open(browser, owner)
    const workspace = await activeWorkspace(page)

    await page.goto('/settings/tenant')
    await page.getByRole('tab', { name: 'Features' }).click()
    // Channels sit under the "Inbox" switch, which is off until the owner
    // asks for it.
    const inbox = page.getByRole('switch', { name: /^inbox$/i })
    const whatsapp = page.getByRole('switch', { name: /^whatsapp inbox$/i })
    await expect(whatsapp).toBeDisabled()
    await inbox.click()
    await expect(inbox).toBeChecked()
    await whatsapp.click()
    await expect(whatsapp).toBeChecked()

    const config = await page.request.get(`/api/tenants/${workspace}/config`)
    const flag = (await config.json()).features.find(
      (f: { name: string }) => f.name === 'WHATSAPP_INBOX'
    )
    expect(flag?.isEnabled).toBe(true)

    await context.close()
  })
})
