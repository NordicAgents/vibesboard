import { hashPassword } from 'better-auth/crypto'
import { uuidv7 } from 'uuidv7'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import { accounts, users } from '@vibesboard/adapter-postgres/schema'
import { onUserCreateAfter } from './on-user-create.ts'
import { authSettings } from './mode.ts'

// The operator confirms the owner's identity out of band on mail-free installations.
async function createUser() {
  const { mode, provider } = authSettings()
  if (mode !== 'password' || provider !== 'none')
    throw new Error('Use the configured sign-up flow on this installation.')
  const email = process.argv[2]?.trim().toLowerCase()
  const password = process.env.PASSWORD
  if (
    !email ||
    !/^\S+@[^@\s]+\.[^@\s]+$/.test(email) ||
    email.length > 254 ||
    !password ||
    password.length < 8 ||
    password.length > 128
  )
    throw new Error(
      'Supply an email address and set PASSWORD to 8–128 characters.'
    )
  const id = uuidv7()
  const hash = await hashPassword(password)
  const name = email.split('@')[0]
  await getMigrateDb().transaction(async tx => {
    const created = await tx
      .insert(users)
      .values({ id, email, emailVerified: true, name })
      .onConflictDoNothing()
      .returning({ id: users.id })
    if (!created.length)
      throw new Error(
        'Account already exists. Use db:set-password for recovery.'
      )
    await tx
      .insert(accounts)
      .values({
        id: uuidv7(),
        providerId: 'credential',
        accountId: id,
        userId: id,
        password: hash
      })
    await onUserCreateAfter({ id, email, name }, tx)
  })
}
createUser()
  .then(() => {
    console.log(
      'Created account and personal workspace with workspace administrator access.'
    )
    process.exit(0)
  })
  .catch(error => {
    console.error(
      error.cause
        ? 'Account creation failed. Check database connectivity and migrations.'
        : error.message
    )
    process.exit(1)
  })
