import { authSettings } from './mode.ts'
import { otpGuard } from './otp.ts'

import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { bearer, deviceAuthorization, emailOTP } from 'better-auth/plugins'
import { uuidv7 } from 'uuidv7'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import { recordActivity } from '@vibesboard/adapter-postgres/activity'
import * as schema from '@vibesboard/adapter-postgres/schema'
import {
  sendSignInCode,
  sendVerifyEmail,
  sendResetPasswordEmail
} from './email.ts'
import { onUserCreateAfter } from './on-user-create.ts'

const baseURL = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

function resolveSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET
  if (secret) return secret
  // `next build` sets NODE_ENV=production but does not inject runtime secrets.
  // getDb() short-circuits to a no-op proxy under the same NEXT_PHASE guard;
  // mirror that here so the auth instance can be constructed at prerender
  // time without throwing. No real auth call runs in this phase.
  if (
    process.env.NEXT_PHASE === 'phase-production-build' ||
    process.env.NEXT_PHASE === 'phase-export'
  ) {
    return 'build-time-placeholder-not-used'
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      '[adapter-better-auth] BETTER_AUTH_SECRET must be set in production. ' +
        'Generate one with: openssl rand -hex 32'
    )
  }
  // Dev fallback — print a loud warning so it doesn't slip into prod silently.
  console.warn(
    '[adapter-better-auth] BETTER_AUTH_SECRET is not set; using a public dev secret. ' +
      'DO NOT use this configuration in production.'
  )
  return 'dev-secret-change-me'
}

function mobilePlugins() {
  return [
    bearer(),
    deviceAuthorization({
      verificationUri: '/mobile-access',
      expiresIn: '10m',
      validateClient: clientId => clientId === 'vibesboard-mobile'
    })
  ] as const
}

function buildAuth() {
  const { mode, provider } = authSettings()
  const otp = mode === 'otp'
  const secret = resolveSecret()
  return betterAuth({
    // Better Auth runs identity ops BEFORE a current_user_id GUC exists, so
    // the RLS-enforced app role would reject INSERTs on `users` / `sessions`
    // / `accounts` (users_self USING clause fails closed). Use the BYPASSRLS
    // migrate role for the identity layer; app code keeps using getDb() +
    // withTenant() for tenant-scoped queries.
    database: drizzleAdapter(getMigrateDb(), {
      provider: 'pg',
      schema,
      usePlural: true
    }),
    baseURL,
    secret,
    session: { expiresIn: 30 * 86400, updateAge: 86400 },
    disabledPaths: otp
      ? [
          '/sign-up/email',
          '/sign-in/email',
          '/sign-in/social',
          '/send-verification-email',
          '/verify-email',
          '/request-password-reset',
          '/reset-password',
          '/change-password',
          '/set-password',
          '/email-otp/check-verification-otp',
          '/email-otp/verify-email',
          '/email-otp/request-password-reset',
          '/forget-password/email-otp',
          '/email-otp/reset-password',
          '/email-otp/request-email-change',
          '/email-otp/change-email'
        ]
      : provider === 'none'
        ? [
            '/sign-up/email',
            '/send-verification-email',
            '/request-password-reset',
            '/reset-password'
          ]
        : [],
    hooks: otp ? { before: otpGuard(secret) } : undefined,
    // Our schema uses uuid columns; Better Auth's default ID generator emits
    // nanoids which would fail the uuid CHECK. Route through uuidv7.
    advanced: { database: { generateId: () => uuidv7() } },
    user: {
      // Preserve the existing avatar field for accounts created through Google.
      fields: {
        image: 'imageUrl'
      },
      additionalFields: {
        // Surface the RISC `disabled` flag on the session user so the app's
        // auth() reader can short-circuit without an extra DB round-trip.
        disabled: { type: 'boolean', input: false, defaultValue: false }
      }
    },
    emailAndPassword: {
      enabled: !otp,
      autoSignIn: false,
      requireEmailVerification: true,
      sendResetPassword:
        !otp && provider !== 'none'
          ? ({ user, url }) => sendResetPasswordEmail({ user, url })
          : undefined
    },
    emailVerification:
      !otp && provider !== 'none'
        ? {
            autoSignInAfterVerification: true,
            sendVerificationEmail: ({ user, url }) =>
              sendVerifyEmail({ user, url })
          }
        : undefined,
    plugins: [
      ...mobilePlugins(),
      ...(otp
        ? [
            emailOTP({
              otpLength: 6,
              expiresIn: 600,
              allowedAttempts: 5,
              storeOTP: 'hashed',
              rateLimit: { window: 60, max: 10 },
              sendVerificationOTP: async ({ email, otp, type }) => {
                if (type !== 'sign-in') throw new Error('Unsupported code type')
                await sendSignInCode(email, otp)
              }
            })
          ]
        : [])
    ],
    databaseHooks: {
      user: {
        create: {
          before: async user => ({
            data: { ...user, name: user.name || user.email.split('@')[0] }
          }),
          after: async user => {
            await onUserCreateAfter(user)
            await recordActivity(getMigrateDb(), {
              action: 'user.signed_up',
              userId: user.id
            })
          }
        }
      },
      session: {
        create: {
          before: async session => {
            // Lazy-import to avoid a module load cycle between config and
            // risc-effects (which transitively pulls schema/client).
            const { isUserDisabled } = await import('./risc-effects.ts')
            if (await isUserDisabled(session.userId)) {
              // Returning false aborts session creation (blocks disabled re-login).
              return false
            }
            return { data: session }
          },
          after: session =>
            recordActivity(getMigrateDb(), {
              action: 'user.signed_in',
              userId: session.userId
            })
        }
      }
    }
  })
}

type AuthInstance = ReturnType<typeof buildAuth>

let _auth: AuthInstance | undefined

/**
 * Lazy singleton — the underlying drizzleAdapter calls getDb() which reads
 * DATABASE_URL at first use. Deferring creation lets `next build` import this
 * module without touching the env (build-time prerendering doesn't actually
 * invoke any auth method).
 */
export const auth = new Proxy({} as AuthInstance, {
  get(_target, prop) {
    if (!_auth) _auth = buildAuth()
    return Reflect.get(_auth as object, prop)
  }
})

export type Auth = AuthInstance
