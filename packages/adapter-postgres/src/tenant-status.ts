import { eq } from 'drizzle-orm'

import { getMigrateDb, type Db } from './client.ts'
import { tenants } from './schema/tenants.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Whether an operator has suspended this workspace, in which case its agents
 * must stop answering on every channel. A lookup failure does not block: the
 * reply path needs the same database and will fail there if it is down.
 */
export async function isTenantSuspended(
  tenantId: string,
  getDb: () => Db = getMigrateDb
): Promise<boolean> {
  if (!UUID.test(tenantId)) return false
  try {
    const [row] = await getDb()
      .select({ status: tenants.status })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1)
    return row?.status === 'suspended'
  } catch (error) {
    console.warn('[tenant-status] lookup failed', error)
    return false
  }
}
