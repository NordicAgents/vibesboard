'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  CONVERSATION_LIMIT,
  conversationKey,
  errorMessage,
  fetchAccounts,
  fetchAgentNames,
  fetchConversations,
  fetchThread,
  sortItems,
  type InboxAccount,
  type InboxChannel,
  type InboxItem,
  type InboxMessage,
  type StatusFilter
} from './inbox-data'

const LIST_INTERVAL = 10_000
const THREAD_INTERVAL = 5_000

/** Must handle its own errors and ignore results once the signal aborts. */
type Load = (signal: AbortSignal) => Promise<void>

/**
 * Runs `load` now and again after each run settles, so slow responses never
 * pile up. A refresh or a new `load` aborts whatever is still in flight.
 * Without an interval it only runs again on refresh.
 */
function usePolling(load: Load | null, interval?: number): () => void {
  const refreshRef = useRef(() => {})

  useEffect(() => {
    if (!load) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | undefined

    const run = async () => {
      clearTimeout(timer)
      controller?.abort()
      const current = new AbortController()
      controller = current
      await load(current.signal)
      if (!current.signal.aborted) schedule()
    }
    const schedule = () => {
      if (interval === undefined) return
      timer = setTimeout(() => {
        if (document.hidden) schedule()
        else void run()
      }, interval)
    }

    refreshRef.current = () => void run()
    void run()

    return () => {
      refreshRef.current = () => {}
      clearTimeout(timer)
      controller?.abort()
    }
  }, [load, interval])

  return useCallback(() => refreshRef.current(), [])
}

interface AccountState {
  accounts: InboxAccount[]
  failed: InboxChannel[]
}

interface ConversationState {
  status: StatusFilter
  byAccount: Record<string, InboxItem[]>
  failed: string[]
}

export function useInboxList({
  tenantId,
  whatsapp,
  instagram,
  status
}: {
  tenantId: string
  whatsapp: boolean
  instagram: boolean
  status: StatusFilter
}) {
  const [accountState, setAccountState] = useState<AccountState | null>(null)
  const [conversationState, setConversationState] =
    useState<ConversationState | null>(null)

  const loadAccounts = useCallback(
    async (signal: AbortSignal) => {
      const channels: InboxChannel[] = []
      if (whatsapp) channels.push('whatsapp')
      if (instagram) channels.push('instagram')

      const results = await Promise.all(
        channels.map(async channel => {
          try {
            return {
              channel,
              accounts: await fetchAccounts(tenantId, channel, signal)
            }
          } catch (error) {
            if (!signal.aborted) {
              console.error(`Failed to load ${channel} accounts:`, error)
            }
            return { channel, accounts: null }
          }
        })
      )
      if (signal.aborted) return

      setAccountState(previous => ({
        accounts: results.flatMap(
          ({ channel, accounts }) =>
            accounts ??
            previous?.accounts.filter(a => a.channel === channel) ??
            []
        ),
        failed: results.filter(r => !r.accounts).map(r => r.channel)
      }))
    },
    [tenantId, whatsapp, instagram]
  )
  const refreshAccounts = usePolling(loadAccounts, 60000)

  const accounts = useMemo(() => accountState?.accounts ?? [], [accountState])

  const loadConversations = useMemo<Load | null>(() => {
    if (accounts.length === 0) return null
    return async signal => {
      await Promise.all(
        accounts.map(async account => {
          const key = account.key
          let rows: InboxItem[] | null = null
          try {
            rows = await fetchConversations(tenantId, account, status, signal)
          } catch (error) {
            if (!signal.aborted)
              console.error('Failed to load conversations:', error)
          }
          if (signal.aborted) return
          setConversationState(previous => {
            const current = previous?.status === status ? previous : null
            const failed = current?.failed.filter(k => k !== key) ?? []
            return {
              status,
              byAccount: {
                ...current?.byAccount,
                [key]: rows ?? current?.byAccount[key] ?? []
              },
              failed: rows ? failed : [...failed, key]
            }
          })
        })
      )
    }
  }, [tenantId, accounts, status])
  const refresh = usePolling(loadConversations, LIST_INTERVAL)

  // Rows loaded for another status are never shown under the current one.
  const current =
    conversationState?.status === status ? conversationState : null

  const items = useMemo(
    () =>
      sortItems(
        accounts.flatMap(account => current?.byAccount[account.key] ?? [])
      ),
    [accounts, current]
  )

  return {
    accounts,
    items,
    loading: !accountState || (accounts.length > 0 && !current),
    inactiveAccounts:
      accountState?.accounts.filter(account => !account.active) ?? [],
    failedChannels: accountState?.failed ?? [],
    failedAccounts: accounts.filter(a => current?.failed.includes(a.key)),
    truncated: Object.values(current?.byAccount ?? {}).some(
      rows => rows.length >= CONVERSATION_LIMIT
    ),
    refreshAccounts,
    refresh
  }
}

interface ThreadState {
  key: string
  item: InboxItem | null
  messages: InboxMessage[] | null
  error: string | null
}

export function useThread(
  tenantId: string,
  account: InboxAccount | null,
  contactId: string | null
) {
  const [state, setState] = useState<ThreadState | null>(null)
  const key = account && contactId ? conversationKey(account, contactId) : null

  const load = useMemo<Load | null>(() => {
    if (!account || !contactId) return null
    const threadKey = conversationKey(account, contactId)
    return async signal => {
      try {
        const thread = await fetchThread(tenantId, account, contactId, signal)
        if (signal.aborted) return
        setState({ key: threadKey, ...thread, error: null })
      } catch (error) {
        if (signal.aborted) return
        console.error('Failed to load messages:', error)
        setState(previous => ({
          key: threadKey,
          item: previous?.key === threadKey ? previous.item : null,
          messages: previous?.key === threadKey ? previous.messages : null,
          error: errorMessage(error)
        }))
      }
    }
  }, [tenantId, account, contactId])
  const refresh = usePolling(load, THREAD_INTERVAL)

  // Never show one contact's messages under another.
  const current = state && state.key === key ? state : null
  return {
    item: current?.item ?? null,
    messages: current?.messages ?? null,
    error: current?.error ?? null,
    refresh
  }
}

/** Names are decoration: without them the inbox says "AI agent". */
export function useAgentNames(tenantId: string): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({})

  useEffect(() => {
    const controller = new AbortController()
    fetchAgentNames(tenantId, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setNames(result)
      })
      .catch(error => {
        if (!controller.signal.aborted) {
          console.error('Failed to load agent names:', error)
        }
      })
    return () => controller.abort()
  }, [tenantId])

  return names
}
