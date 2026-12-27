/**
 * The operator's Users screen: search, sign a person out, disable and restore.
 * Every run creates its own accounts.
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
const PASSWORD = 'Managed-Pass-123!'

type State = Awaited<ReturnType<BrowserContext['storageState']>>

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

const emailOf = (name: string) => `e2e-users-${name}-${RUN}@vibesboard.local`

async function anonymous() {
  return playwrightRequest.newContext({
    baseURL: BASE_URL,
    extraHTTPHeaders: { Origin: BASE_URL }
  })
}

/** Sign in and hand back the cookies, or the refusal's status. */
async function signIn(name: string) {
  const api = await anonymous()
  try {
    const res = await api.post('/api/auth/sign-in/email', {
      data: { email: emailOf(name), password: PASSWORD }
    })
    return { status: res.status(), state: await api.storageState() }
  } finally {
    await api.dispose()
  }
}

async function createAccount(name: string): Promise<State> {
  const api = await anonymous()
  const signUp = await api.post('/api/auth/sign-up/email', {
    data: { email: emailOf(name), password: PASSWORD, name: `Person ${name}` }
  })
  expect(signUp.status(), 'sign-up').toBe(200)
  await api.dispose()
  await query(
    sql =>
      sql`UPDATE users SET email_verified = true WHERE email = ${emailOf(name)}`
  )
  const session = await signIn(name)
  expect(session.status, 'sign-in').toBe(200)
  return session.state
}

async function open(browser: Browser, state: State) {
  const context = await browser.newContext({
    baseURL: BASE_URL,
    storageState: state
  })
  return { context, page: await context.newPage() }
}

test.describe.serial('Operator user management', () => {
  let operator: State
  let person: State

  test.beforeAll(async () => {
    operator = await createAccount('operator')
    person = await createAccount('person')
    await query(
      sql =>
        sql`UPDATE users SET is_super_admin = true WHERE email = ${emailOf('operator')}`
    )
  })

  test.afterAll(async () => {
    await query(
      sql =>
        sql`UPDATE users SET is_super_admin = false WHERE email = ${emailOf('operator')}`
    )
  })

  test('only a super admin can list or change accounts', async () => {
    const api = await playwrightRequest.newContext({
      baseURL: BASE_URL,
      storageState: person
    })
    expect((await api.get('/api/admin/users')).status()).toBe(403)
    const ids = await query(
      sql => sql`SELECT id FROM users WHERE email = ${emailOf('operator')}`
    )
    const patch = await api.patch(`/api/admin/users/${ids[0].id}`, {
      data: { disabled: true }
    })
    expect(patch.status()).toBe(403)
    await api.dispose()
  })

  test('search, then sign the person out', async ({ browser }) => {
    const them = await open(browser, person)
    await them.page.goto('/agents')
    await expect(them.page).toHaveURL(/\/agents/)

    const { context, page } = await open(browser, operator)
    await page.goto('/admin/users')
    await page.getByLabel('Search users').fill(emailOf('person'))
    await expect(page.getByText('1 in total')).toBeVisible()

    await page
      .getByRole('button', { name: `Sign out ${emailOf('person')}` })
      .click()
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Sign out' })
      .click()
    await expect(
      page.getByText(`${emailOf('person')} is signed out`)
    ).toBeVisible()

    await them.page.goto('/agents')
    await expect(them.page).toHaveURL(/sign-in/)
    await them.context.close()
    await context.close()
  })

  test('disable blocks sign-in until the account is enabled', async ({
    browser
  }) => {
    person = (await signIn('person')).state
    const them = await open(browser, person)
    expect((await them.page.request.get('/api/agents')).status()).toBe(200)

    const { context, page } = await open(browser, operator)
    await page.goto('/admin/users')
    await page.getByLabel('Search users').fill(emailOf('person'))
    await page
      .getByRole('button', { name: `Disable ${emailOf('person')}` })
      .click()
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Disable account' })
      .click()
    await expect(page.getByText('Disabled', { exact: true })).toBeVisible()

    expect((await them.page.request.get('/api/agents')).status()).toBe(401)
    expect((await signIn('person')).status).not.toBe(200)

    await page
      .getByRole('button', { name: `Enable ${emailOf('person')}` })
      .click()
    await expect(
      page.getByRole('button', { name: `Disable ${emailOf('person')}` })
    ).toBeVisible()
    expect((await signIn('person')).status).toBe(200)

    await them.context.close()
    await context.close()
  })

  test('the operator cannot act on their own account', async ({ browser }) => {
    const { context, page } = await open(browser, operator)
    await page.goto('/admin/users')
    await page.getByLabel('Search users').fill(emailOf('operator'))
    await expect(page.getByText('You', { exact: true })).toBeVisible()
    await expect(
      page.getByRole('button', { name: `Disable ${emailOf('operator')}` })
    ).toHaveCount(0)
    await context.close()
  })
})
