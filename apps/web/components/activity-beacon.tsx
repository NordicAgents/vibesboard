'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { normaliseActivityPath } from '@/lib/activity-path'

/**
 * Reports which screen of the app a signed-in person is on. Mounted only on a
 * shared platform; sends the screen (`/agents/:id`), never its contents.
 */
export function ActivityBeacon() {
  const pathname = usePathname()
  const last = useRef<string | null>(null)

  useEffect(() => {
    const path = pathname ? normaliseActivityPath(pathname) : null
    if (!path || path === last.current) return
    last.current = path
    void fetch('/api/activity', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
      keepalive: true
    }).catch(() => {})
  }, [pathname])

  return null
}
