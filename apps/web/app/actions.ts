'use server'
import 'server-only'

import { type VibeAgent } from '@vibesboard/contracts'
import { getAgentsForTenant } from '@vibesboard/agents/server'
import { getActiveTenant } from '@/lib/tenant-context'

export async function getAgents(userId?: string | null): Promise<VibeAgent[]> {
  if (!userId) return []

  try {
    const activeTenantId = await getActiveTenant(userId)
    if (!activeTenantId) return []
    return await getAgentsForTenant(activeTenantId)
  } catch {
    return []
  }
}
