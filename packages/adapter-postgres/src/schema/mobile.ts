import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  primaryKey,
  foreignKey,
  index
} from 'drizzle-orm/pg-core'
import { notifications } from './conversations.ts'
import { users, sessions } from './users.ts'
import { tenantMembers } from './tenants.ts'

// Better Auth uses the plural schema export when usePlural is enabled.
export const deviceCodes = pgTable('device_codes', {
  id: uuid('id').primaryKey(),
  deviceCode: text('device_code').notNull().unique(),
  userCode: text('user_code').notNull().unique(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  clientId: text('client_id'),
  scope: text('scope'),
  status: text('status').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  lastPolledAt: timestamp('last_polled_at', { withTimezone: true }),
  pollingInterval: integer('polling_interval')
})

export const mobilePushDevices = pgTable(
  'mobile_push_devices',
  {
    tenantId: uuid('tenant_id').notNull(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    token: text('token').notNull()
  },
  t => ({
    pk: primaryKey({ columns: [t.tenantId, t.sessionId] }),
    bySession: index('mobile_push_session_idx').on(t.sessionId),
    membership: foreignKey({
      name: 'mobile_push_member_fk',
      columns: [t.tenantId, t.userId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.userId]
    }).onDelete('cascade')
  })
)

// Only the notification writer and the background worker access this outbox.
// FK cascades revoke pending work on opt-out, sign-out or membership removal.
export const mobilePushQueue = pgTable(
  'mobile_push_queue',
  {
    notificationId: uuid('notification_id')
      .notNull()
      .references(() => notifications.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    ticketId: text('ticket_id'),
    attempts: integer('attempts').notNull().default(0),
    checks: integer('checks').notNull().default(0),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull().defaultNow(),
    leaseId: uuid('lease_id')
  },
  t => ({
    pk: primaryKey({ columns: [t.notificationId, t.sessionId] }),
    registration: foreignKey({
      name: 'mobile_push_queue_device_fk',
      columns: [t.tenantId, t.sessionId],
      foreignColumns: [mobilePushDevices.tenantId, mobilePushDevices.sessionId]
    }).onDelete('cascade'),
    due: index('mobile_push_due_idx').on(t.dueAt),
    lease: index('mobile_push_lease_idx').on(t.leaseId),
    device: index('mobile_push_device_idx').on(t.tenantId, t.sessionId)
  })
)
