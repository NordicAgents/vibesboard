import { createAuthMiddleware, APIError } from 'better-auth/api'
import { createHmac } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { getMigrateDb } from '@vibesboard/adapter-postgres/client'
import {
  consumeRateLimit,
  getTrustedClientAddress
} from '@vibesboard/policy/rate-limit'

// Serialize sends across replicas, including requests straddling a fixed window.
async function reserveSend(email: string, salt: string) {
  const key = createHmac('sha256', salt)
    .update('otp-send:' + email)
    .digest('hex')
  return getMigrateDb().transaction(async tx => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${key},0))`
    )
    const inserted = await tx.execute(sql`
      insert into request_rate_limits(scope,key_hash,window_start,request_count)
      select 'otp-cooldown',${key},clock_timestamp(),1 where not exists (
        select 1 from request_rate_limits where scope='otp-cooldown' and key_hash=${key}
        and window_start > clock_timestamp() - interval '30 seconds'
      ) returning 1`)
    return inserted.length === 1
  })
}

export function otpGuard(secret: string) {
  const salt = createHmac('sha256', secret).update('otp-limits').digest('hex')
  return createAuthMiddleware(async ctx => {
    const sending = ctx.path === '/email-otp/send-verification-otp'
    if (!sending && ctx.path !== '/sign-in/email-otp') return
    if (sending && ctx.body?.type !== 'sign-in')
      throw new APIError('BAD_REQUEST')
    const email = ctx.body?.email
    if (
      typeof email !== 'string' ||
      email.length > 254 ||
      email !== email.trim()
    )
      throw new APIError('BAD_REQUEST')
    const ip =
      getTrustedClientAddress(ctx.headers ?? new Headers()) ?? 'unknown'
    const scope = sending ? 'otp-send' : 'otp-verify'
    const consume = async (identifier: string, limit: number, kind: string) =>
      (
        await consumeRateLimit({
          scope: scope + '-' + kind,
          identifier,
          salt,
          limit,
          windowMs: 600000
        })
      ).allowed
    if (
      !(await consume(ip, sending ? 30 : 100, 'ip')) ||
      !(await consume(email.toLowerCase(), sending ? 10 : 20, 'email')) ||
      (sending && !(await reserveSend(email.toLowerCase(), salt)))
    ) {
      throw new APIError('TOO_MANY_REQUESTS', {
        message: 'Please wait before trying again.'
      })
    }
  })
}
