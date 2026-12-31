import { pgTable, uuid, text, timestamp, index } from 'drizzle-orm/pg-core'
import { users } from './users.ts'
import { tenants } from './tenants.ts'

/**
 * What signed-in people do on a shared platform: an action name, who, where and
 * when. Never message content. Operator-only: the app role cannot read it.
 */
export const activityEvents = pgTable(
  'activity_events',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id').references(() => tenants.id, {
      onDelete: 'cascade'
    }),
    action: text('action').notNull(),
    /** A screen path or a feature name — nothing a person typed. */
    detail: text('detail'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow()
  },
  t => ({
    byTime: index('activity_events_created_idx').on(t.createdAt),
    byUser: index('activity_events_user_idx').on(t.userId, t.createdAt),
    byAction: index('activity_events_action_idx').on(t.action, t.createdAt)
  })
)
