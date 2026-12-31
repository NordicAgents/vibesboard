import 'server-only'
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import {
  getMigrateDb,
  type Db,
  type DbTx
} from '@vibesboard/adapter-postgres/client'
import { DEFAULT_NOTIFICATION_CONFIG } from './notification-defaults.ts'
import {
  sendExpoAlerts,
  getExpoReceipts,
  nextDelivery,
  maxAttempts,
  maxChecks,
  type Delivery,
  type Outcome,
  type Gateway,
  type Progress
} from './push.ts'

// This is an infrastructure worker with no viewer session. Check all access
// both in the notification transaction and when claiming delayed work. The
// in-app flags default to enabled, so an explicit false on either overrides.
const config = sql`COALESCE(a.notification_config, ${JSON.stringify(DEFAULT_NOTIFICATION_CONFIG)}::text::jsonb)`
const eligibility = sql`
  JOIN sessions s ON s.id=d.session_id AND s.user_id=d.user_id AND s.expires_at > now()
  JOIN users u ON u.id=d.user_id AND NOT u.disabled
  JOIN tenants t ON t.id=d.tenant_id AND t.status IN ('active','trial')
  JOIN tenant_members m ON m.tenant_id=d.tenant_id AND m.user_id=d.user_id
  JOIN agents a ON a.id=n.agent_id AND a.tenant_id=n.tenant_id
  JOIN conversations c ON c.id=n.conversation_id AND c.tenant_id=n.tenant_id AND c.agent_id=a.id
  WHERE (u.is_super_admin OR a.user_id=d.user_id OR m.role IN ('TENANT_ADMIN','SUPER_ADMIN'))
    AND ${config} @> '{"enabled":true,"inApp":{"enabled":true}}'::jsonb
    AND ${config} -> 'events' @> jsonb_build_array(n.event)
    AND NOT EXISTS (
      SELECT 1 FROM tenant_feature_toggles tf
      WHERE tf.tenant_id=n.tenant_id AND NOT tf.is_enabled
        AND tf.feature_flag_name IN ('AGENT_NOTIFICATIONS','AGENT_NOTIFICATIONS_INAPP')
    )
`
const fingerprint = sql`encode(sha256(convert_to(d.token, 'UTF8')), 'hex')`

export async function queueMobileAlerts(
  tx: DbTx,
  notificationId: string,
  tenantId: string
) {
  // Multiple sessions can share one registered handset. Prefer the newest
  // authorized session. A fingerprint binds old tickets to the original token.
  await tx.execute(sql`
    INSERT INTO mobile_push_queue (notification_id,tenant_id,session_id,token_hash)
    SELECT DISTINCT ON (d.user_id,d.token) n.id, n.tenant_id, d.session_id, ${fingerprint}
    FROM notifications n
    JOIN mobile_push_devices d ON d.tenant_id=n.tenant_id
    ${eligibility}
      AND n.tenant_id=${tenantId} AND n.id=${notificationId}
    ORDER BY d.user_id,d.token,s.created_at DESC,d.session_id
    ON CONFLICT DO NOTHING
  `)
}

type Job = Delivery & Progress & { notificationId: string; sessionId: string }
type Result = { job: Job; outcome: Outcome }

async function claim(db: Db, lease: string) {
  // A lost worker consumes one attempt. Leases expire automatically and a
  // late response cannot overwrite a newer worker's result for the same job.
  return db.execute<Job>(sql`
    WITH due AS (
      SELECT notification_id,session_id FROM mobile_push_queue
      WHERE due_at<=now()
      ORDER BY due_at
      LIMIT 100 FOR UPDATE SKIP LOCKED
    ), claimed AS (
      UPDATE mobile_push_queue q
      SET lease_id=${lease}, due_at=now()+interval '2 minutes',
        attempts=q.attempts+CASE WHEN q.ticket_id IS NULL THEN 1 ELSE 0 END,
        checks=q.checks+CASE WHEN q.ticket_id IS NOT NULL THEN 1 ELSE 0 END
      FROM due
      WHERE q.notification_id=due.notification_id AND q.session_id=due.session_id
      RETURNING q.*
    )
    SELECT q.notification_id AS "notificationId", q.session_id AS "sessionId",
      q.ticket_id AS ticket,q.attempts,q.checks,d.token,d.user_id AS "userId",
      n.tenant_id AS "tenantId", n.agent_id AS "agentId", n.conversation_id AS "conversationId", n.event
    FROM claimed q
    JOIN notifications n ON n.id=q.notification_id AND n.tenant_id=q.tenant_id
    JOIN mobile_push_devices d ON d.tenant_id=q.tenant_id AND d.session_id=q.session_id
    ${eligibility}
      AND q.token_hash=${fingerprint}
      AND q.attempts<=${maxAttempts} AND q.checks<=${maxChecks}
      AND n.created_at>now()-CASE WHEN q.ticket_id IS NULL THEN interval '1 hour' ELSE interval '24 hours' END
  `)
}

async function processBatch(
  jobs: Job[],
  origin: string,
  key: string,
  transport: Gateway
): Promise<Result[]> {
  const send = jobs.filter(job => !job.ticket)
  const check = jobs.filter(job => job.ticket)
  const [tickets, receipts] = await Promise.all([
    sendExpoAlerts(send, origin, key, transport),
    getExpoReceipts(
      check.map(job => job.ticket!),
      key,
      transport
    )
  ])
  return [
    ...send.map((job, i) => ({ job, outcome: tickets[i]! })),
    ...check.map((job, i) => ({ job, outcome: receipts[i]! }))
  ]
}

async function finish(db: Db, lease: string, results: Result[]) {
  // No raw token in the queue, SQL parameters or logs. A stale error for an
  // old registration must never clear the device's replacement token.
  const updates = results.map(({ job, outcome }) => {
    // Null means the job is finished. A null delay leaves it for the DELETE below.
    const next = nextDelivery(job, outcome)
    return {
      notification_id: job.notificationId,
      session_id: job.sessionId,
      user_id: job.userId,
      unregister: outcome === 'unregister',
      ticket: next?.ticket ?? null,
      checks: next?.checks ?? null,
      delay: next?.delay ?? null
    }
  })
  const records = sql`jsonb_to_recordset(${JSON.stringify(updates)}::jsonb)
    AS x(notification_id uuid, session_id uuid, user_id uuid, unregister boolean, ticket text, checks integer, delay integer)`
  await db.transaction(async tx => {
    if (updates.some(row => row.unregister)) {
      await tx.execute(sql`
        DELETE FROM mobile_push_devices d
        USING mobile_push_queue q, ${records}
        WHERE q.lease_id=${lease} AND q.notification_id=x.notification_id AND q.session_id=x.session_id
          AND x.unregister AND d.user_id=x.user_id AND d.tenant_id=q.tenant_id AND q.token_hash=${fingerprint}
      `)
    }
    if (updates.some(row => row.delay !== null)) {
      await tx.execute(sql`
        UPDATE mobile_push_queue q SET ticket_id=x.ticket, checks=x.checks,
          due_at=now()+x.delay * interval '1 minute', lease_id=NULL
        FROM ${records}
        WHERE q.lease_id=${lease} AND q.notification_id=x.notification_id AND q.session_id=x.session_id AND x.delay IS NOT NULL
      `)
    }
    // Includes expired, unauthorized and invalidated jobs filtered at claim.
    await tx.execute(sql`DELETE FROM mobile_push_queue WHERE lease_id=${lease}`)
  })
  const failed = results.filter(
    ({ job, outcome }) =>
      outcome !== 'done' &&
      outcome !== 'unregister' &&
      !nextDelivery(job, outcome)
  ).length
  if (failed)
    console.warn('[push] Delivery or receipt attempts exhausted', failed)
  return failed
}

export async function runMobileAlerts(
  db: Db = getMigrateDb(),
  transport: Gateway = fetch
) {
  const key = process.env.EXPO_ACCESS_TOKEN
  const url = process.env.NEXT_PUBLIC_APP_URL
  if (process.env.MOBILE_PUSH_ENABLED !== 'true')
    return { processed: 0, failed: 0 }
  if (!url || !key) throw new Error('Push worker configuration is incomplete')
  const server = new URL(url)
  if (server.protocol !== 'https:' || server.username || server.password)
    throw new Error('Invalid push origin')
  const deadline = Date.now() + 30000
  let processed = 0,
    failed = 0
  for (let i = 0; i < 5 && Date.now() < deadline; i++) {
    const lease = randomUUID()
    const jobs = await claim(db, lease)
    const results = await processBatch(jobs, server.origin, key, transport)
    failed += await finish(db, lease, results)
    processed += jobs.length
    if (jobs.length < 100) break
  }
  return { processed, failed }
}
