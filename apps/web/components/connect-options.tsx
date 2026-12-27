'use client'

import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'

/**
 * One obvious way to connect a channel, with the developer methods behind a
 * toggle. Without a one-click method, the others are shown directly.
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
      {primary && (
        <Button
          type="button"
          variant="link"
          size="sm"
          aria-expanded={showOthers}
          onClick={() => setShowOthers(value => !value)}
        >
          Other ways to connect
        </Button>
      )}
      {(!primary || showOthers) && others}
    </div>
  )
}
