'use client'

import { useId } from 'react'
import { Switch } from '@/components/ui/switch'

interface Props {
  checked: boolean
  disabled?: boolean
  onCheckedChange: (checked: boolean) => void
}

export function AnonymousChatSwitch({
  checked,
  disabled,
  onCheckedChange
}: Props) {
  const hint = useId()
  return (
    <label className="flex w-full items-center justify-between gap-3">
      <span className="min-w-0">
        <span className="block text-sm font-medium text-foreground">
          Allow anonymous chat
        </span>
        <span id={hint} className="block text-xs text-muted-foreground">
          {checked
            ? 'Anyone with the link can chat.'
            : 'Visitors need a password or invite code.'}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <span
          aria-hidden="true"
          className="text-sm font-semibold text-foreground"
        >
          {checked ? 'On' : 'Off'}
        </span>
        <Switch
          aria-label="Allow anonymous chat"
          aria-describedby={hint}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onCheckedChange}
        />
      </span>
    </label>
  )
}
