import { and, eq, desc } from 'drizzle-orm'
import { type Db, withDb } from '@vibesboard/adapter-postgres/client'
import { withTenant } from '@vibesboard/adapter-postgres/tenant-context'
import { bookingEnquiries } from '@vibesboard/adapter-postgres/schema'
import type { BookingEnquiryDocument } from '@vibesboard/contracts'
import { rowToBookingEnquiry } from './db.ts'

export function listEnquiriesForAgent(
  tenantId: string,
  agentId: string,
  limit = 100,
  db?: Db,
): Promise<BookingEnquiryDocument[]> {
  return listEnquiries(tenantId, agentId, limit, db)
}

export function listEnquiriesForTenant(
  tenantId: string,
  limit = 100,
  db?: Db,
): Promise<BookingEnquiryDocument[]> {
  return listEnquiries(tenantId, undefined, limit, db)
}

function listEnquiries(
  tenantId: string,
  agentId: string | undefined,
  limit: number,
  db?: Db,
): Promise<BookingEnquiryDocument[]> {
  const read = async (client: Pick<Db, 'select'>) => {
    const rows = await client
      .select()
      .from(bookingEnquiries)
      .where(
        and(
          eq(bookingEnquiries.tenantId, tenantId),
          agentId === undefined ? undefined : eq(bookingEnquiries.agentId, agentId),
        ),
      )
      .orderBy(desc(bookingEnquiries.createdAt), desc(bookingEnquiries.id))
      .limit(limit)
    return rows.map(rowToBookingEnquiry)
  }
  if (db) return read(db)
  return withTenant({ tenantId, userId: null, isSuperAdmin: false }, () =>
    withDb(read),
  )
}
