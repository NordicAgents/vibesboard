import { it, expect, vi } from 'vitest'
import { withTestDb } from '@vibesboard/adapter-postgres/test-utils'
import {
  users,
  tenantMembers,
  verifications,
  requestRateLimits
} from '@vibesboard/adapter-postgres/schema'
import { eq } from 'drizzle-orm'

const deliver = vi.hoisted(() => vi.fn())
vi.mock('../email.ts', () => ({ sendSignInCode: deliver }))
it('restricts sign-in to OTP, throttles sends, rejects replay and preserves tenant identity', async () => {
  await withTestDb(async ({ adminDb, schemaName }) => {
    vi.stubEnv('AUTH_MODE', 'otp')
    vi.stubEnv('EMAIL_PROVIDER', 'mailpit')
    vi.stubEnv('BETTER_AUTH_SECRET', 'otp-test-only-long-random-secret-12345')
    vi.stubEnv(
      'DATABASE_MIGRATE_URL',
      (process.env.DATABASE_MIGRATE_URL ??
        'postgres://vibesboard_migrate:vibesboard_migrate@localhost:5432/vibesboard_dev') +
        '?search_path=' +
        schemaName +
        ',public&idle_timeout=1'
    )
    try {
      vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://localhost:3000')
      const { auth } = await import('../config.ts')
      let email = 'person@example.org'
      const post = (path: string, data: object) =>
        auth.handler(
          new Request('http://localhost:3000/api/auth/' + path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, ...data })
          })
        )
      for (const path of [
        'sign-up/email',
        'sign-in/email',
        'sign-in/social',
        'sign-in/magic-link',
        'email-otp/check-verification-otp'
      ]) {
        expect(
          (
            await post(path, {
              name: 'Person',
              password: 'password123',
              provider: 'google',
              type: 'sign-in',
              otp: '123456'
            })
          ).ok
        ).toBe(false)
      }
      const send = () =>
        post('email-otp/send-verification-otp', { type: 'sign-in' })
      expect((await send()).ok).toBe(true)
      expect((await send()).status).toBe(429)
      const otp = deliver.mock.calls[0][1]
      expect(otp).toMatch(/^\d{6}$/)
      const verify = () => post('sign-in/email-otp', { otp })
      const result = await verify()
      expect(result.headers.get('set-cookie')).toContain('session_token')
      expect((await verify()).ok).toBe(false)
      const rows = await adminDb
        .select()
        .from(users)
        .where(eq(users.email, email))
      expect(rows).toHaveLength(1)
      expect(rows[0].emailVerified).toBe(true)
      expect(
        await adminDb
          .select()
          .from(tenantMembers)
          .where(eq(tenantMembers.userId, rows[0].id))
      ).toHaveLength(1)
      // The test schema is isolated. Advance the cooldown without delaying the suite.
      await adminDb.delete(requestRateLimits)
      expect((await send()).ok).toBe(true)
      const again = await post('sign-in/email-otp', {
        otp: deliver.mock.calls.at(-1)![1]
      })
      expect((await again.json()).user.id).toBe(rows[0].id)
      expect(
        await adminDb
          .select()
          .from(tenantMembers)
          .where(eq(tenantMembers.userId, rows[0].id))
      ).toHaveLength(1)

      email = 'attempts@example.org'
      expect((await send()).ok).toBe(true)
      const correct = deliver.mock.calls.at(-1)![1]
      const wrong = correct === '000000' ? '111111' : '000000'
      for (let i = 0; i < 5; i++) {
        expect((await post('sign-in/email-otp', { otp: wrong })).ok).toBe(false)
      }
      expect((await post('sign-in/email-otp', { otp: correct })).ok).toBe(false)

      email = 'expired@example.org'
      expect((await send()).ok).toBe(true)
      const expiring = deliver.mock.calls.at(-1)![1]
      await adminDb.update(verifications).set({ expiresAt: new Date(0) })
      expect((await post('sign-in/email-otp', { otp: expiring })).ok).toBe(
        false
      )
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
