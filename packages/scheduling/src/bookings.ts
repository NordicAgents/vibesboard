import { and, eq, lt, ne, gt, gte, lte, inArray } from 'drizzle-orm'
import { uuidv7 } from 'uuidv7'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import * as schema from '@vibesboard/adapter-postgres/schema'
import { getMigrateDb, withDb } from '@vibesboard/adapter-postgres/client'
import { withTenant } from '@vibesboard/adapter-postgres/tenant-context'
import { bookings, calendarConnections, conversations } from '@vibesboard/adapter-postgres/schema'
import type { BookingDocument, CalendarProvider } from '@vibesboard/contracts'
import { rowToBooking } from './db.ts'

type Db = PostgresJsDatabase<typeof schema>
const ACTIVE: ('confirmed' | 'rescheduled')[] = ['confirmed', 'rescheduled']

// Serialize all appointment mutations on this connection across workers. Keep
// the lock through the Google write and commit so stale Calendar reads are safe.
export async function withCalendarLock<T>(
  tenantId: string,
  connectionId: string,
  work: (tx: Db) => Promise<T>,
): Promise<T> {
  return getMigrateDb().transaction(async tx => {
    const [connection] = await tx.select({ id: calendarConnections.id })
      .from(calendarConnections)
      .where(and(eq(calendarConnections.tenantId, tenantId), eq(calendarConnections.id, connectionId)))
      .for('update')
    if (!connection) throw new Error('Calendar connection unavailable')
    return work(tx)
  })
}

export async function hasAppointmentOverlap(
  db: Db, tenantId: string, connectionId: string,
  start: Date, end: Date, excludeId?: string,
): Promise<boolean> {
  const rows = await db.select({ id: bookings.id }).from(bookings)
    .where(and(
      eq(bookings.tenantId, tenantId),
      eq(bookings.calendarConnectionId, connectionId),
      inArray(bookings.status, ACTIVE),
      lt(bookings.startTime, end),
      gt(bookings.endTime, start),
      excludeId ? ne(bookings.id, excludeId) : undefined,
    )).limit(1)
  return rows.length > 0
}

export interface UpsertBookingParams {
  tenantId: string
  agentId: string
  conversationId?: string | null
  calendarConnectionId: string
  provider: CalendarProvider
  externalEventId: string
  title: string
  startTime: string
  endTime: string
  timezone: string
  attendeeName: string
  attendeeEmail: string
  description?: string
  meetLink?: string
}

/**
 * Insert a booking, idempotent on the active natural key
 * (agent_id, start_time, attendee_email). On conflict the existing active
 * booking is returned — mirrors the deterministic-id retry behavior so a
 * Google Calendar timeout retry never double-books.
 */
export async function upsertBooking(
  p: UpsertBookingParams,
  db: Db = getMigrateDb(),
): Promise<BookingDocument> {
  const inserted = await db
    .insert(bookings)
    .values({
      id: uuidv7(),
      tenantId: p.tenantId,
      agentId: p.agentId,
      conversationId: p.conversationId ?? null,
      calendarConnectionId: p.calendarConnectionId,
      provider: p.provider,
      externalEventId: p.externalEventId,
      title: p.title,
      startTime: new Date(p.startTime),
      endTime: new Date(p.endTime),
      timezone: p.timezone,
      attendeeName: p.attendeeName,
      attendeeEmail: p.attendeeEmail,
      description: p.description ?? null,
      meetLink: p.meetLink ?? null,
      status: 'confirmed',
    })
    .onConflictDoNothing({
      target: [bookings.agentId, bookings.startTime, bookings.attendeeEmail],
      where: inArray(bookings.status, ACTIVE),
    })
    .returning()
  if (inserted[0]) return rowToBooking(inserted[0])
  // Conflict: an active booking already exists — return it.
  const existing = await findActiveBookingByAttendee(
    p.tenantId,
    p.agentId,
    p.attendeeEmail,
    p.startTime,
    db,
  )
  return existing!
}

export async function findActiveBookingByAttendee(
  tenantId: string,
  agentId: string,
  attendeeEmail: string,
  startTime: string,
  db: Db = getMigrateDb(),
): Promise<BookingDocument | null> {
  const rows = await db
    .select()
    .from(bookings)
    .where(
      and(
        eq(bookings.tenantId, tenantId),
        eq(bookings.agentId, agentId),
        eq(bookings.attendeeEmail, attendeeEmail),
        inArray(bookings.status, ACTIVE),
      ),
    )
  const target = new Date(startTime).getTime()
  const match = rows.find(
    (r) => Math.abs(r.startTime.getTime() - target) < 60_000, // 1-min tolerance
  )
  return match ? rowToBooking(match) : null
}

export async function setBookingStatus(
  tenantId: string,
  bookingId: string,
  patch: {
    status: 'cancelled' | 'rescheduled'
    startTime?: string
    endTime?: string
    cancelledAt?: string
  },
  db: Db = getMigrateDb(),
): Promise<void> {
  await db
    .update(bookings)
    .set({
      status: patch.status,
      ...(patch.startTime ? { startTime: new Date(patch.startTime) } : {}),
      ...(patch.endTime ? { endTime: new Date(patch.endTime) } : {}),
      ...(patch.cancelledAt ? { cancelledAt: new Date(patch.cancelledAt) } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(bookings.tenantId, tenantId), eq(bookings.id, bookingId)))
}

export async function listVisitorBookings(
  tenantId: string, agentId: string, externalId: string, db: Db = getMigrateDb(),
): Promise<BookingDocument[]> {
  const rows = await db.select({ booking: bookings }).from(bookings)
    .innerJoin(conversations, eq(bookings.conversationId, conversations.id))
    .where(and(
      eq(bookings.tenantId, tenantId), eq(bookings.agentId, agentId),
      // A same-tenant handoff keeps the originating conversation.
      eq(conversations.tenantId, tenantId),
      eq(conversations.externalId, externalId), inArray(bookings.status, ACTIVE),
    )).orderBy(bookings.startTime)
  return rows.map(({ booking }) => rowToBooking(booking))
}

export async function listBookingsForDay(
  tenantId: string,
  agentId: string,
  date: string, // YYYY-MM-DD
  attendeeEmail: string | null,
  db: Db = getMigrateDb(),
): Promise<BookingDocument[]> {
  const dayStart = new Date(`${date}T00:00:00.000Z`)
  const dayEnd = new Date(`${date}T23:59:59.999Z`)
  const rows = await db
    .select()
    .from(bookings)
    .where(
      and(
        eq(bookings.tenantId, tenantId),
        eq(bookings.agentId, agentId),
        gte(bookings.startTime, dayStart),
        lte(bookings.startTime, dayEnd),
        inArray(bookings.status, ACTIVE),
      ),
    )
    .orderBy(bookings.startTime)
  const mapped = rows.map(rowToBooking)
  return attendeeEmail
    ? mapped.filter(
        (b) => b.attendeeEmail.toLowerCase() === attendeeEmail.toLowerCase(),
      )
    : mapped
}

/** Active appointments for a member's workspace, including those in progress. */
export async function listUpcomingBookings(
  tenantId: string,
  now = new Date(),
  db?: Db,
) {
  const read = async (client: Pick<Db, 'select'>) => {
    const rows = await client
      .select({
        id: bookings.id,
        agentId: bookings.agentId,
        title: bookings.title,
        startTime: bookings.startTime,
        endTime: bookings.endTime,
        timezone: bookings.timezone,
        attendeeName: bookings.attendeeName,
        attendeeEmail: bookings.attendeeEmail,
        description: bookings.description,
        meetLink: bookings.meetLink,
        status: bookings.status,
      })
      .from(bookings)
      .where(
        and(
          eq(bookings.tenantId, tenantId),
          gt(bookings.endTime, now),
          inArray(bookings.status, ACTIVE),
        ),
      )
      .orderBy(bookings.startTime, bookings.id)
      .limit(100)
    return rows.map((row) => ({
      ...row,
      startTime: row.startTime.toISOString(),
      endTime: row.endTime.toISOString(),
    }))
  }
  if (db) return read(db)
  return withTenant({ tenantId, userId: null, isSuperAdmin: false }, () =>
    withDb(read),
  )
}
