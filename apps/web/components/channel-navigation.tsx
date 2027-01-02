'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Inbox, Cable } from 'lucide-react'
import { channelSection } from '@/lib/channel-navigation'
import { cn } from '@vibesboard/utils'
export function ChannelNavigation() {
  const section = channelSection(usePathname() || '')
  return (
    <nav aria-label="Messaging" className="mx-2 space-y-1 border-t pt-3">
      {(
        [
          { id: 'inbox', label: 'Inbox', icon: Inbox },
          { id: 'channels', label: 'Channels', icon: Cable }
        ] as const
      ).map(({ id, label, icon: Icon }) => (
        <Link
          key={id}
          href={'/' + id}
          aria-current={section === id ? 'page' : undefined}
          className={cn(
            'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted',
            section === id && 'bg-muted text-foreground'
          )}
        >
          <Icon
            className={cn(
              'size-4',
              section === id
                ? 'text-green-700 dark:text-lime-300'
                : 'text-muted-foreground'
            )}
          />
          {label}
        </Link>
      ))}
    </nav>
  )
}
