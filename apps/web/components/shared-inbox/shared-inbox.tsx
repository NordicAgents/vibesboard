'use client'

import Link from 'next/link'
import { useMemo, useState, useRef, useEffect } from 'react'
import { Inbox, Search, Settings2 } from 'lucide-react'
import toast from 'react-hot-toast'
import type { InboxConversationStatus } from '@vibesboard/contracts'
import { cn } from '@vibesboard/utils'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'

import {
  CHANNEL_LABELS,
  errorMessage,
  matchesSource,
  patchConversation,
  resolveSource,
  searchItems,
  unreadTotal,
  type InboxAccount,
  type InboxChannel,
  type InboxItem,
  type StatusFilter
} from './inbox-data'
import { EmptyDetail, InboxDetail } from './inbox-detail'
import { InboxList } from './inbox-list'
import { ErrorNotice } from './inbox-parts'
import { useAgentNames, useInboxList, useThread } from './use-shared-inbox'

export interface SharedInboxProps {
  tenantId: string
  whatsapp: boolean
  instagram: boolean
  initialChannel?: InboxChannel
  initialAccount?: string
}

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'snoozed', label: 'Snoozed' }
]

export default function SharedInbox(props: SharedInboxProps) {
  // A new workspace or deep link starts clean instead of inheriting the
  // previous selection, filters and rows.
  const key = JSON.stringify([
    props.tenantId,
    props.whatsapp,
    props.instagram,
    props.initialChannel,
    props.initialAccount
  ])
  return <SharedInboxView key={key} {...props} />
}

function SourceSelect({
  accounts,
  value,
  onChange
}: {
  accounts: InboxAccount[]
  value: string
  onChange: (source: string) => void
}) {
  const channels = [...new Set(accounts.map(account => account.channel))]
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        aria-label="Filter by account"
        className="h-9 rounded-xl px-3 text-xs"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All accounts</SelectItem>
        {channels.length > 1 &&
          channels.map(channel => (
            <SelectItem key={channel} value={channel}>
              All {CHANNEL_LABELS[channel]}
            </SelectItem>
          ))}
        {accounts.map(account => (
          <SelectItem key={account.key} value={account.key}>
            {CHANNEL_LABELS[account.channel]} · {account.label}
            {account.detail && account.detail !== account.label
              ? ` (${account.detail})`
              : ''}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function NoAccounts({
  enabled,
  hasInactive
}: {
  enabled: boolean
  hasInactive: boolean
}) {
  const [title, text] = !enabled
    ? [
        'No messaging channels enabled',
        'Ask your workspace administrator to enable WhatsApp or Instagram.'
      ]
    : hasInactive
      ? [
          'Reconnect to keep receiving messages',
          'None of your connected accounts is active.'
        ]
      : [
          'Bring your conversations together',
          'Connect an account to see its messages here.'
        ]
  return (
    <div className="flex min-h-0 w-full flex-1 items-center justify-center p-6 text-center">
      <div className="max-w-sm">
        <Inbox
          className="mx-auto mb-4 size-10 text-muted-foreground"
          aria-hidden
        />
        <h1 className="text-base font-semibold text-foreground">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{text}</p>
        {enabled && (
          <Button asChild className="mt-5">
            <Link href="/channels">
              {hasInactive ? 'Manage channels' : 'Connect a channel'}
            </Link>
          </Button>
        )}
      </div>
    </div>
  )
}

function SharedInboxView({
  tenantId,
  whatsapp,
  instagram,
  initialChannel,
  initialAccount
}: SharedInboxProps) {
  const [status, setStatus] = useState<StatusFilter>('all')
  const [chosenSource, setChosenSource] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const detail = useRef<HTMLElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const [selected, setSelected] = useState<InboxItem | null>(null)
  const [updatingKey, setUpdatingKey] = useState<string | null>(null)

  useEffect(() => {
    if (selected) {
      detail.current?.focus({ preventScroll: true })
    } else if (trigger.current) {
      trigger.current.focus({ preventScroll: true })
      trigger.current = null
    }
  }, [selected])

  const inbox = useInboxList({ tenantId, whatsapp, instagram, status })
  const agentNames = useAgentNames(tenantId)

  const selectedAccount = selected
    ? (inbox.accounts.find(a => a.key === selected.account.key) ??
      selected.account)
    : null
  const thread = useThread(
    tenantId,
    selectedAccount,
    selected?.contactId ?? null
  )
  // The thread is polled most often, so it knows the conversation best.
  const current =
    selected &&
    (thread.item ??
      inbox.items.find(item => item.key === selected.key) ??
      selected)

  const source = resolveSource(inbox.accounts, chosenSource, {
    channel: initialChannel,
    account: initialAccount
  })
  const inSource = useMemo(
    () => inbox.items.filter(item => matchesSource(item, source)),
    [inbox.items, source]
  )
  const visible = useMemo(
    () => searchItems(inSource, search),
    [inSource, search]
  )
  const unread = unreadTotal(inSource)

  const refresh = () => {
    inbox.refresh()
    thread.refresh()
  }

  const markRead = async (item: InboxItem) => {
    try {
      await patchConversation(tenantId, item, { markAsRead: true })
      refresh()
    } catch (error) {
      console.error('Failed to mark conversation as read:', error)
      toast.error(`Could not mark ${item.name} as read`)
    }
  }

  // Reading starts when someone opens a conversation, never on page load.
  const select = (item: InboxItem) => {
    trigger.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    setSelected(item)
    if (item.conversation.unreadCount > 0) void markRead(item)
  }

  const changeStatus = async (
    item: InboxItem,
    next: InboxConversationStatus
  ) => {
    setUpdatingKey(item.key)
    try {
      await patchConversation(tenantId, item, { status: next })
      toast.success(
        next === 'open' ? 'Conversation reopened' : `Conversation ${next}`
      )
      refresh()
    } catch (error) {
      toast.error(errorMessage(error))
    } finally {
      setUpdatingKey(key => (key === item.key ? null : key))
    }
  }

  if (
    !inbox.loading &&
    inbox.accounts.length === 0 &&
    inbox.failedChannels.length === 0
  ) {
    return (
      <NoAccounts
        enabled={whatsapp || instagram}
        hasInactive={inbox.inactiveAccounts.length > 0}
      />
    )
  }

  const emptyMessage = search.trim()
    ? 'No conversations match your search.'
    : inbox.accounts.length === 0 || inbox.failedAccounts.length > 0
      ? 'Conversations could not be loaded.'
      : status !== 'all'
        ? `No ${status} conversations.`
        : 'No conversations yet. New messages will appear here.'

  return (
    <div className="flex min-h-0 w-full flex-1 overflow-hidden bg-background">
      <section
        aria-label="Inbox"
        className={cn(
          'min-h-0 w-full shrink-0 flex-col border-border bg-card md:flex md:w-80 md:border-r xl:w-96',
          selected ? 'hidden' : 'flex'
        )}
      >
        <div className="space-y-2 border-b border-border p-3">
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold text-foreground">Inbox</h1>
            {unread > 0 && (
              <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground">
                {unread} unread
              </span>
            )}
            <Link
              href="/channels"
              className="ml-auto inline-flex items-center gap-1 rounded text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Settings2 className="size-3.5" aria-hidden />
              Channels
            </Link>
          </div>

          <div className="relative">
            <Search
              className="absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              type="search"
              aria-label="Search conversations"
              placeholder="Search name, number or message"
              value={search}
              onChange={event => setSearch(event.target.value)}
              className="h-9 rounded-xl pr-3 pl-9"
            />
          </div>

          {inbox.accounts.length > 1 && (
            <SourceSelect
              accounts={inbox.accounts}
              value={source}
              onChange={value => {
                setChosenSource(value)
                setSelected(null)
              }}
            />
          )}

          <div
            role="group"
            aria-label="Filter by status"
            className="grid grid-cols-4 rounded-xl bg-muted p-0.5"
          >
            {STATUS_FILTERS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={status === value}
                onClick={() => setStatus(value)}
                className={cn(
                  'rounded-[10px] py-1 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                  status === value
                    ? 'bg-card font-medium text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {inbox.failedChannels.length > 0 && (
          <ErrorNotice onRetry={inbox.refreshAccounts}>
            {inbox.failedChannels.map(c => CHANNEL_LABELS[c]).join(' and ')}{' '}
            accounts could not be loaded.
          </ErrorNotice>
        )}
        {inbox.failedAccounts.length > 0 && (
          <ErrorNotice onRetry={inbox.refresh}>
            Could not update {inbox.failedAccounts.map(a => a.label).join(', ')}
            . Conversations may be missing or out of date.
          </ErrorNotice>
        )}
        {inbox.inactiveAccounts.length > 0 && (
          <p className="border-b border-border bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
            {inbox.inactiveAccounts.map(a => a.label).join(', ')} not connected.{' '}
            <Link
              href="/channels"
              className="font-medium underline underline-offset-2"
            >
              Reconnect
            </Link>
          </p>
        )}

        {inbox.accounts.some(a => a.active && a.needsSetup) && (
          <Link className="border-b p-3 text-xs underline" href="/channels">
            Check message delivery for{' '}
            {inbox.accounts
              .filter(a => a.active && a.needsSetup)
              .map(a => a.label)
              .join(', ')}
          </Link>
        )}
        <InboxList
          items={visible}
          loading={inbox.loading}
          selectedKey={selected?.key ?? null}
          emptyMessage={emptyMessage}
          truncated={inbox.truncated}
          onSelect={select}
        />
      </section>

      <section
        ref={detail}
        tabIndex={-1}
        aria-label="Conversation"
        className={cn(
          'min-h-0 min-w-0 flex-1 flex-col outline-none md:flex',
          selected ? 'flex' : 'hidden'
        )}
      >
        {current ? (
          <InboxDetail
            tenantId={tenantId}
            item={current}
            messages={thread.messages}
            error={thread.error}
            agentNames={agentNames}
            updating={updatingKey === current.key}
            onBack={() => setSelected(null)}
            onChanged={refresh}
            onRetry={thread.refresh}
            onMarkRead={() => void markRead(current)}
            onStatusChange={next => void changeStatus(current, next)}
          />
        ) : (
          <EmptyDetail
            items={visible}
            loading={inbox.loading}
            onSelect={select}
          />
        )}
      </section>
    </div>
  )
}
