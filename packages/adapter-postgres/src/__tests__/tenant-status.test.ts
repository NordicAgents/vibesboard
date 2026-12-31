import { describe, expect, it } from 'vitest'
import { uuidv7 } from 'uuidv7'
import { withTestDb } from '../test-utils.ts'
import { tenants } from '../schema/index.ts'
import { isTenantSuspended } from '../tenant-status.ts'

describe('isTenantSuspended', () => {
  it('is true only for a suspended workspace', async () => {
    await withTestDb(async ({ adminDb }) => {
      const active = uuidv7()
      const stopped = uuidv7()
      await adminDb.insert(tenants).values([
        { id: active, name: 'On', slug: `on-${active}` },
        {
          id: stopped,
          name: 'Off',
          slug: `off-${stopped}`,
          status: 'suspended'
        }
      ])
      expect(await isTenantSuspended(active, () => adminDb)).toBe(false)
      expect(await isTenantSuspended(stopped, () => adminDb)).toBe(true)
    })
  })

  it('does not block when it cannot tell', async () => {
    const broken = () => {
      throw new Error('no database')
    }
    expect(await isTenantSuspended(uuidv7(), broken)).toBe(false)
    expect(await isTenantSuspended('tenant-1', broken)).toBe(false)
  })
})
