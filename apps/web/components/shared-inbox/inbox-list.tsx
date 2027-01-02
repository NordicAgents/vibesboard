'use client'

import { Bot, Pause, UserRound } from 'lucide-react'
import { cn } from '@vibesboard/utils'

import {
  agentContext,
  CONVERSATION_LIMIT,
  formatRelativeTime,
  type InboxItem
} from './inbox-data'
import { ChannelBadge, ContactAvatar, UnreadBadge } from './inbox-parts'

function AgentMark({ item }: { item: InboxItem }) {
  const { mode } = agentContext(item)
  if (!item.account.active)
    return <span className="text-xs text-muted-foreground">History</span>
  if (mode === 'handed-off') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] leading-none font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
        <UserRound className="size-3" aria-hidden />
        Needs you
      </span>
    )
  }
  if (mode === 'manual') return null
  const Icon = mode === 'paused' ? Pause : Bot
  const label = mode === 'paused' ? 'Agent paused' : 'Agent replies'
  return (
    <span className="shrink-0 text-muted-foreground" title={label}>
      <Icon className="size-3.5" aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  )
}

function ConversationRow({
  item,
  selected,
  onSelect
}: {
  item: InboxItem
  selected: boolean
  onSelect: (item: InboxItem) => void
}) {
  const { conversation } = item
  const unread = conversation.unreadCount > 0

  return (
    <li>
      <button
        type="button"
        aria-current={selected || undefined}
        onClick={() => onSelect(item)}
        className={cn(
          'flex w-full items-start gap-3 border-b border-l-2 border-b-border border-l-transparent px-3 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
          selected ? 'border-l-primary bg-muted' : 'hover:bg-muted/60'
        )}
      >
        <ContactAvatar item={item} />
        <span className="min-w-0 flex-1 space-y-1">
          <span className="flex items-baseline justify-between gap-2">
            <span
              className={cn(
                'truncate text-sm text-foreground',
                unread ? 'font-semibold' : 'font-medium'
              )}
            >
              {item.name}
            </span>
            <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
              {formatRelativeTime(conversation.lastMessageAt)}
            </span>
          </span>
          <span className="flex items-center justify-between gap-2">
            <span
              className={cn(
                'truncate text-xs',
                unread ? 'text-foreground' : 'text-muted-foreground'
              )}
            >
              {conversation.lastMessagePreview || 'No messages'}
            </span>
            <UnreadBadge count={conversation.unreadCount} />
          </span>
          <span className="flex items-center gap-1.5">
            <ChannelBadge channel={item.channel} />
            <span className="min-w-0 truncate text-[11px] text-muted-foreground">
              {item.account.label}
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-1.5">
              {conversation.status !== 'open' && (
                <span className="text-[11px] text-muted-foreground capitalize">
                  {conversation.status}
                </span>
              )}
              <AgentMark item={item} />
            </span>
          </span>
        </span>
      </button>
    </li>
  )
}

function ListSkeleton() {
  return (
    <div role="status" className="flex-1 overflow-hidden">
      <span className="sr-only">Loading conversations</span>
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          className="flex animate-pulse gap-3 border-b border-border p-3"
        >
          <div className="size-9 shrink-0 rounded-full bg-muted" />
          <div className="flex-1 space-y-2 pt-1">
            <div className="h-3 w-1/2 rounded bg-muted" />
            <div className="h-3 w-4/5 rounded bg-muted" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function InboxList({
  items,
  loading,
  selectedKey,
  emptyMessage,
  truncated,
  onSelect
}: {
  items: InboxItem[]
  loading: boolean
  selectedKey: string | null
  emptyMessage: string
  truncated: boolean
  onSelect: (item: InboxItem) => void
}) {
  if (loading) return <ListSkeleton />

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {items.length === 0 ? (
        <p className="px-6 py-12 text-center text-sm text-muted-foreground">
          {emptyMessage}
        </p>
      ) : (
        <ul aria-label="Conversations">
          {items.map(item => (
            <ConversationRow
              key={item.key}
              item={item}
              selected={item.key === selectedKey}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
      {truncated && (
        <p className="p-3 text-center text-[11px] text-muted-foreground">
          Showing the {CONVERSATION_LIMIT} most recent conversations per
          account. Search covers only these.
        </p>
      )}
    </div>
  )
}
