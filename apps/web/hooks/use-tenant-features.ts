'use client'

import { useState, useEffect, useCallback } from 'react'

interface TenantFeatureStatus {
  name: string
  isEnabled: boolean
}

/**
 * Hook to fetch all enabled features for a tenant in a single request.
 * Avoids N+1 feature gate API calls on pages with multiple feature-gated buttons.
 */
export function useTenantFeatures(tenantId: string | null) {
  const [result, setResult] = useState<{
    id: string
    features: Set<string>
  } | null>(null)
  useEffect(() => {
    if (!tenantId) return
    const controller = new AbortController()
    async function load(id: string) {
      let features = new Set<string>()
      try {
        const res = await fetch(
          '/api/tenants/' + encodeURIComponent(id) + '/config',
          { signal: controller.signal }
        )
        if (res.ok) {
          const data = await res.json()
          const statuses: TenantFeatureStatus[] =
            data.tenant?.features || data.features || []
          features = new Set(statuses.filter(f => f.isEnabled).map(f => f.name))
        }
      } catch (err) {
        if (!controller.signal.aborted)
          console.error('Failed to fetch tenant features:', err)
      }
      if (!controller.signal.aborted) setResult({ id, features })
    }
    void load(tenantId)
    return () => controller.abort()
  }, [tenantId])
  const features = result?.id === tenantId ? result.features : empty
  const loading = !!tenantId && result?.id !== tenantId
  const isEnabled = useCallback(
    (name: string) => features.has(name),
    [features]
  )
  return { features, loading, isEnabled }
}
const empty = new Set<string>()
