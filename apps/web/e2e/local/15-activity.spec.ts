/**
 * Activity tracking and the operator actions in the admin panel, on a shared
 * platform. Every run creates its own accounts and workspace.
 */
import {
  test,
  expect,
  request as playwrightRequest,
  type Browser,
  type BrowserContext
} from '@playwright/test'
import postgres from 'postgres'
import { BASE_URL } from '../constants.ts'

const MIGRATE_URL =
  process.env.DATABASE_MIGRATE_URL ??
  'postgres://vibesboard_migrate:vibesboard_migrate@localhost:5434/vibesboard_dev'

const RUN = Date.now()
const PASSWORD = 'Activity-Pass-123!'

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
  const email = `e2e-activity-${name}-${RUN}@vibesboard.local`
  const api = await playwrightRequest.newContext({
    baseURL: BASE_URL,
    extraHTTPHeaders: { Origin: BASE_URL }
  })
  try {
    const signUp = await api.post('/api/auth/sign-up/email', {
      data: { email, password: PASSWORD, name: `Activity ${name}` }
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

const api = (account: Account) =>
  playwrightRequest.newContext({
    baseURL: BASE_URL,
    storageState: account.state,
    extraHTTPHeaders: { Origin: BASE_URL }
  })

test.describe.serial('Activity tracking and operator actions', () => {
  let operator: Account
  let owner: Account
  let workspaceId: string
  let sharePath: string
  let agentId: string
  const slug = `e2e-admin-tenant-act-${RUN}`

  test.beforeAll(async () => {
    operator = await createAccount('operator')
    owner = await createAccount('owner')
    await query(
      sql =>
        sql`UPDATE users SET is_super_admin = true WHERE email = ${operator.email}`
    )
  })

  test.afterAll(async () => {
    await query(async sql => {
      await sql`DELETE FROM tenants WHERE slug = ${slug}`
      await sql`UPDATE users SET is_super_admin = false WHERE email = ${operator.email}`
    })
  })

  test('sign-up, sign-in, screens and a new agent are recorded', async ({
    browser
  }) => {
    const { context, page } = await open(browser, owner)
    const seen = page.waitForResponse(res =>
      res.url().endsWith('/api/activity')
    )
    await page.goto('/agents')
    expect((await seen).status()).toBe(204)

    const created = await page.request.post('/api/agents', {
      data: {
        name: `Tracked ${RUN}`,
        instructions: 'Be helpful.',
        allowAnonymous: true
      },
      headers: { Origin: BASE_URL }
    })
    expect(created.status(), await created.text()).toBe(200)
    const agent = (await created.json()).agent
    agentId = agent.id
    sharePath = `/${agent.tenantSlug}/${agent.agentUrl}`
    await context.close()

    const admin = await api(operator)
    const people = await admin.get(
      `/api/admin/activity?view=people&search=${encodeURIComponent(owner.email)}`
    )
    const person = (await people.json()).users[0]
    expect(person).toMatchObject({ email: owner.email, agents: 1 })

    const events = await admin.get(
      `/api/admin/activity?view=events&userId=${person.id}`
    )
    const actions = (await events.json()).events.map(
      (e: { action: string }) => e.action
    )
    expect(actions).toEqual(
      expect.arrayContaining([
        'user.signed_up',
        'user.signed_in',
        'page.viewed',
        'agent.created'
      ])
    )
    await admin.dispose()
  })

  test('only a super admin can read activity', async () => {
    const regular = await api(owner)
    const res = await regular.get('/api/admin/activity')
    expect(res.status()).toBe(403)
    await regular.dispose()
  })

  test('the operator reads it on the Activity screen', async ({ browser }) => {
    const { context, page } = await open(browser, operator)
    await page.goto('/admin/activity')
    await expect(page.getByText('Active in 7 days')).toBeVisible()
    await expect(page.getByText('Created an agent').first()).toBeVisible()

    await page.getByRole('tab', { name: 'People' }).click()
    await page.getByLabel('Search by email').fill(owner.email)
    await page.getByRole('button', { name: owner.email }).click()
    await expect(page.getByRole('cell', { name: 'Signed up' })).toBeVisible()
    await context.close()
  })

  test('suspending a workspace stops its public agent', async ({ browser }) => {
    const visitor = await open(browser)
    expect((await visitor.page.goto(sharePath))?.status()).toBe(200)

    const workspace = await query(
      sql => sql`SELECT tenant_id FROM agents WHERE id = ${agentId}`
    )
    const tenantId = workspace[0].tenant_id as string
    const admin = await api(operator)
    const suspend = await admin.put(`/api/admin/tenants/${tenantId}`, {
      data: { status: 'suspended' }
    })
    expect(suspend.status()).toBe(200)

    expect((await visitor.page.goto(sharePath))?.status()).toBe(404)
    const chat = await visitor.page.request.post(
      `/api/public/agents/${agentId}/chat`,
      {
        data: { messages: [{ id: 'm1', role: 'user', content: 'hello' }] },
        headers: { Origin: BASE_URL }
      }
    )
    expect(chat.status(), await chat.text()).toBe(403)

    await admin.put(`/api/admin/tenants/${tenantId}`, {
      data: { status: 'active' }
    })
    expect((await visitor.page.goto(sharePath))?.status()).toBe(200)
    await admin.dispose()
    await visitor.context.close()
  })

  test('the operator manages a workspace they do not belong to, safely', async () => {
    const admin = await api(operator)
    const ownerId = (
      await query(sql => sql`SELECT id FROM users WHERE email = ${owner.email}`)
    )[0].id as string

    const created = await admin.post('/api/admin/tenants', {
      data: { name: 'E2E Activity Team', slug, created_by: ownerId }
    })
    expect(created.status(), await created.text()).toBe(201)
    workspaceId = (await created.json()).tenant.id

    const reserved = await admin.put(`/api/admin/tenants/${workspaceId}`, {
      data: { slug: 'settings' }
    })
    expect(reserved.status()).toBe(400)

    const invite = await admin.post(`/api/tenants/${workspaceId}/invitations`, {
      data: {
        email: `e2e-activity-mate-${RUN}@vibesboard.local`,
        role: 'MEMBER'
      }
    })
    expect(invite.status(), await invite.text()).toBe(201)

    const demote = await admin.put(
      `/api/tenants/${workspaceId}/users/${ownerId}/role`,
      { data: { role: 'MEMBER' } }
    )
    expect(demote.status()).toBe(409)
    await admin.dispose()
  })
})
