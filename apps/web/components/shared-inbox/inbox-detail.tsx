'use client'

import Link from 'next/link'
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCheck,
  CheckCircle2,
  Clock,
  Inbox,
  MailOpen,
  Pause,
  RotateCcw,
  UserRound
} from 'lucide-react'
import type {
  InboxConversationStatus,
  InstagramInboxMessageDocument,
  WhatsAppInboxMessageDocument
} from '@vibesboard/contracts'

import { MessageThread as InstagramThread } from '@/components/instagram-inbox/message-thread'
import { Button } from '@/components/ui/button'
import { MessageThread as WhatsAppThread } from '@/components/whatsapp-inbox/message-thread'

import {
  agentContext,
  formatRelativeTime,
  type AgentMode,
  type InboxItem,
  type InboxMessage
} from './inbox-data'
import {
  ChannelBadge,
  ContactAvatar,
  ErrorNotice,
  UnreadBadge
} from './inbox-parts'

const AGENT_ICONS = {
  manual: UserRound,
  active: Bot,
  paused: Pause,
  'handed-off': UserRound
}

function agentText(mode: AgentMode, name: string): string {
  switch (mode) {
    case 'manual':
      return 'Manual replies'
    case 'active':
      return `${name} replies automatically`
    case 'paused':
      return `${name} is paused`
    case 'handed-off':
      return `${name} handed this to your team`
  }
}

function Thread({
  tenantId,
  item,
  messages,
  onChanged
}: {
  tenantId: string
  item: InboxItem
  messages: InboxMessage[]
  onChanged: () => void
}) {
  const shared = {
    tenantId,
    accountId: item.account.id,
    readOnly: !item.account.active,
    defaultAgentId: item.account.defaultAgentId,
    onMessageSent: onChanged
  }
  // Keyed by conversation so a half-written reply cannot reach someone else.
  return item.channel === 'whatsapp' ? (
    <WhatsAppThread
      key={item.key}
      {...shared}
      conversation={item.conversation}
      messages={messages as WhatsAppInboxMessageDocument[]}
    />
  ) : (
    <InstagramThread
      key={item.key}
      {...shared}
      conversation={item.conversation}
      messages={messages as InstagramInboxMessageDocument[]}
    />
  )
}

export function InboxDetail({
  tenantId,
  item,
  messages,
  error,
  agentNames,
  updating,
  onBack,
  onChanged,
  onRetry,
  onMarkRead,
  onStatusChange
}: {
  tenantId: string
  item: InboxItem
  messages: InboxMessage[] | null
  error: string | null
  agentNames: Record<string, string>
  updating: boolean
  onBack: () => void
  onChanged: () => void
  onRetry: () => void
  onMarkRead: () => void
  onStatusChange: (status: InboxConversationStatus) => void
}) {
  const { mode, agentId } = agentContext(item)
  const AgentIcon = AGENT_ICONS[mode]
  const { status, unreadCount } = item.conversation

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-3 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="size-8 shrink-0 md:hidden"
            aria-label="Back to conversations"
            onClick={onBack}
          >
            <ArrowLeft />
          </Button>
          <ChannelBadge channel={item.channel} />
          <span className="truncate text-xs text-foreground">
            {item.account.label}
          </span>
          {status !== 'open' && (
            <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground capitalize">
              {status}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          {unreadCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2.5"
              onClick={onMarkRead}
            >
              <MailOpen className="!size-3.5" />
              Mark read
            </Button>
          )}
          {status === 'open' ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2.5"
                title="Hide from Open until the customer writes again"
                disabled={updating}
                onClick={() => onStatusChange('snoozed')}
              >
                <Clock className="!size-3.5" />
                Snooze
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1 px-2.5"
                disabled={updating}
                onClick={() => onStatusChange('resolved')}
              >
                <CheckCircle2 className="!size-3.5" />
                Resolve
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1 px-2.5"
              disabled={updating}
              onClick={() => onStatusChange('open')}
            >
              <RotateCcw className="!size-3.5" />
              Reopen
            </Button>
          )}
        </div>

        <div className="flex w-full items-center gap-1.5 text-xs text-muted-foreground">
          <AgentIcon className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">
            {!item.account.active
              ? 'History only'
              : agentText(mode, (agentId && agentNames[agentId]) || 'AI agent')}
          </span>
          <span aria-hidden>·</span>
          <Link
            href="/channels"
            className="shrink-0 font-medium text-foreground underline-offset-2 hover:underline"
          >
            Manage
          </Link>
        </div>
      </div>

      {error && (
        <ErrorNotice onRetry={onRetry}>
          {messages
            ? 'New messages could not be loaded.'
            : 'Messages could not be loaded.'}{' '}
          {error}
        </ErrorNotice>
      )}

      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0">
          {messages ? (
            <Thread
              tenantId={tenantId}
              item={item}
              messages={messages}
              onChanged={onChanged}
            />
          ) : (
            !error && (
              <div role="status" className="animate-pulse space-y-3 p-4">
                <span className="sr-only">Loading messages</span>
                <div className="h-10 w-3/5 rounded-2xl bg-muted" />
                <div className="ml-auto h-10 w-2/5 rounded-2xl bg-muted" />
                <div className="h-16 w-1/2 rounded-2xl bg-muted" />
              </div>
            )
          )}
        </div>
      </div>
    </>
  )
}

const MAX_SUGGESTIONS = 3

/** Shown beside the list until a conversation is chosen. */
export function EmptyDetail({
  items,
  loading,
  onSelect
}: {
  items: InboxItem[]
  loading: boolean
  onSelect: (item: InboxItem) => void
}) {
  if (loading) return null

  const unread = items.filter(item => item.conversation.unreadCount > 0)
  const suggestions = unread.length
    ? unread.slice(0, MAX_SUGGESTIONS)
    : items.slice(0, 1)
  const Icon = items.length && !unread.length ? CheckCheck : Inbox
  const [title, text] = unread.length
    ? [
        'Waiting for you',
        unread.length === 1
          ? '1 conversation has unread messages.'
          : `${unread.length} conversations have unread messages.`
      ]
    : items.length
      ? [
          'No unread messages here',
          'Pick up the latest conversation or choose another from the list.'
        ]
      : [
          'Choose a conversation',
          'Messages from your connected accounts appear in the list.'
        ]

  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-sm">
        <div className="text-center">
          <span className="mx-auto mb-3 flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Icon className="size-5" aria-hidden />
          </span>
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{text}</p>
        </div>

        {suggestions.length > 0 && (
          <div className="mt-5 space-y-2">
            {suggestions.map(item => (
              <button
                key={item.key}
                type="button"
                onClick={() => onSelect(item)}
                className="group flex w-full items-center gap-3 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <ContactAvatar item={item} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-foreground">
                      {item.name}
                    </span>
                    <ChannelBadge channel={item.channel} />
                    <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
                      {formatRelativeTime(item.conversation.lastMessageAt)}
                    </span>
                  </span>
                  <span className="mt-1 flex items-center gap-2">
                    <span className="truncate text-xs text-muted-foreground">
                      {item.conversation.lastMessagePreview || 'No messages'}
                    </span>
                    <UnreadBadge count={item.conversation.unreadCount} />
                  </span>
                </span>
                <ArrowRight
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  aria-hidden
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
