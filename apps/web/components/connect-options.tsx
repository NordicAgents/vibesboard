'use client'

import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'

/**
 * One obvious way to connect a channel, with the developer methods behind a
 * toggle, even when only manual credentials are configured.
 */
export function ConnectOptions({
  primary,
  others
}: {
  primary: ReactNode
  others: ReactNode
}) {
  const [showOthers, setShowOthers] = useState(false)

  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {primary}
      {others && (
        <Button
          type="button"
          variant="link"
          size="sm"
          aria-expanded={showOthers}
          onClick={() => setShowOthers(value => !value)}
        >
          Advanced settings
        </Button>
      )}
      {showOthers && others}
    </div>
  )
}
