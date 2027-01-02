'use client'

import { useState, type ReactNode } from 'react'
import { AlertCircle, Instagram, MessageCircle } from 'lucide-react'
import { cn } from '@vibesboard/utils'

import { CHANNEL_LABELS, type InboxChannel, type InboxItem } from './inbox-data'

const CHANNEL_ICONS = { whatsapp: MessageCircle, instagram: Instagram }

const CHANNEL_STYLES: Record<InboxChannel, string> = {
  whatsapp:
    'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  instagram: 'bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-300'
}

export function ChannelBadge({ channel }: { channel: InboxChannel }) {
  const Icon = CHANNEL_ICONS[channel]
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] leading-none font-medium',
        CHANNEL_STYLES[channel]
      )}
    >
      <Icon className="size-3" aria-hidden />
      {CHANNEL_LABELS[channel]}
    </span>
  )
}

export function ContactAvatar({ item }: { item: InboxItem }) {
  // Instagram avatar links expire, so a dead one falls back to the initial.
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const initial = item.name.replace(/^[@+]/, '')[0]?.toUpperCase() || '?'

  return (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-sm font-medium text-muted-foreground"
    >
      {item.avatarUrl && item.avatarUrl !== failedUrl ? (
        /* These come from rotating CDN hostnames that next/image cannot
           allow-list. */
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={item.avatarUrl}
          alt=""
          className="size-full object-cover"
          onError={() => setFailedUrl(item.avatarUrl ?? null)}
        />
      ) : (
        initial
      )}
    </span>
  )
}

export function UnreadBadge({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground tabular-nums">
      {count > 99 ? '99+' : count}
      <span className="sr-only"> unread</span>
    </span>
  )
}

export function ErrorNotice({
  children,
  onRetry
}: {
  children: ReactNode
  onRetry: () => void
}) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 border-b border-border bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950/50 dark:text-red-200"
    >
      <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1">{children}</p>
      <button
        type="button"
        onClick={onRetry}
        className="shrink-0 rounded font-medium underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        Retry
      </button>
    </div>
  )
}
