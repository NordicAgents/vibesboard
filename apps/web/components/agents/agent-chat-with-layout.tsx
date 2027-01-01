'use client'

import type { VisitorStats } from './agent-responses'
import { useDirectoryPage } from './use-directory-page'
import * as React from 'react'
import { useRouter, useSearchParams } from 'next/navigation'

import {
  type AgentSharePayload,
  type VibeAgent,
  type VibeAgentConversation
} from '@vibesboard/contracts'
import { formatDate, cn } from '@vibesboard/utils'
import { DashboardLayout } from '@/components/layouts/dashboard-layout'
import { useSecondarySidebarSetter } from '@/components/layouts/secondary-sidebar-context'
import {
  DashboardSidebar,
  DashboardSidebarSection,
  DashboardSidebarItem
} from '@/components/layouts/dashboard-sidebar'
import { useAgentPageShell } from '@/components/agents/agent-page-shell-context'
import { useSidebar } from '@/components/sidebar-context'
import { AgentDashboardTabs } from '@/components/agents/agent-dashboard-tabs'
import { AgentFocusView } from '@/components/agents/agent-focus-view'
import { AgentAskChat } from '@/components/agents/agent-ask-chat'
import { ConversationView } from '@/components/agents/conversation-modal'
import { Button } from '@/components/ui/button'
import { IconRefresh } from '@/components/ui/icons'
import { getConversationPreview } from '@vibesboard/agents/conversation-preview'
import { Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'

interface AgentChatWithLayoutProps {
  agent: VibeAgent
  ownerId: string
  ownerSessions: VibeAgentConversation[]
  stats: VisitorStats
  visitorSessions: VibeAgentConversation[]
  handoffConversations?: VibeAgentConversation[]
  hasUnsyncedConversations: boolean
  share: AgentSharePayload
  activeTab?: string | null
  canEdit: boolean
}

export function AgentChatWithLayout({
  agent,
  ownerId,
  ownerSessions,
  visitorSessions,
  stats,
  handoffConversations = [],
  hasUnsyncedConversations,
  share,
  activeTab,
  canEdit
}: AgentChatWithLayoutProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const agentPageShell = useAgentPageShell()
  const { isSidebarOpen, setIsSidebarOpen: setMainSidebarOpen } = useSidebar()
  const setSecondarySidebar = useSecondarySidebarSetter()
  const setAgentSidebarOpen = agentPageShell?.setIsSidebarOpen
  const wasConfiguringRef = React.useRef(false)

  // Sync sidebar (Dashboard vs Ask AI) with the URL
  // Only auto-close when activeTab changes to null AND we're not in focus mode
  React.useEffect(() => {
    if (!setAgentSidebarOpen) return
    if (activeTab) {
      setAgentSidebarOpen(canEdit)
    }
    // When no tab param: don't force-close — let focus mode keep the sidebar open
    // if it was explicitly opened via the Dashboard button
  }, [activeTab, setAgentSidebarOpen, canEdit])

  // ?edit=1 (from the agent list and the success screen) opens the editor
  const wantsEditor = searchParams.get('edit') === '1'
  React.useEffect(() => {
    if (wantsEditor && canEdit) setAgentSidebarOpen?.(true)
  }, [wantsEditor, canEdit, setAgentSidebarOpen])

  // Collapse main sidebar only on the transition into configure mode
  React.useEffect(() => {
    const isConfiguring = Boolean(agentPageShell?.isSidebarOpen)
    if (isConfiguring && !wasConfiguringRef.current) {
      setMainSidebarOpen(false)
    }
    wasConfiguringRef.current = isConfiguring
  }, [agentPageShell?.isSidebarOpen, setMainSidebarOpen])

  const [activeSessionId, setActiveSessionId] = React.useState<string | null>(
    () => {
      const sessionParam = searchParams.get('session')
      if (sessionParam && ownerSessions.find(s => s.id === sessionParam)) {
        return sessionParam
      }
      return ownerSessions[0]?.id ?? null
    }
  )
  const [selectedConversation, setSelectedConversation] =
    React.useState<VibeAgentConversation | null>(null)
  const visitorId = searchParams.get('session')
  React.useEffect(() => {
    if (!visitorId) {
      setSelectedConversation(null)
      return
    }
    const visitor = visitorSessions.find(session => session.id === visitorId)
    setSelectedConversation(visitor ?? null)
  }, [visitorId, visitorSessions, activeTab])

  const [refreshingSummaries, setRefreshingSummaries] = React.useState(false)
  const [deletingConversationId, setDeletingConversationId] = React.useState<
    string | null
  >(null)
  const [isDeleting, setIsDeleting] = React.useState(false)

  const handleDeleteConversation = React.useCallback(async () => {
    if (!deletingConversationId) return
    setIsDeleting(true)
    try {
      const res = await fetch(
        `/api/agents/${agent.id}/conversations/${deletingConversationId}`,
        { method: 'DELETE' }
      )
      if (!res.ok) throw new Error('Failed to delete')
      toast.success('Conversation deleted')
      if (selectedConversation?.id === deletingConversationId) {
        setSelectedConversation(null)
      }
      router.refresh()
    } catch {
      toast.error('Failed to delete conversation')
    } finally {
      setIsDeleting(false)
      setDeletingConversationId(null)
    }
  }, [deletingConversationId, agent.id, selectedConversation?.id, router])

  // Sync activeSessionId with URL
  React.useEffect(() => {
    const sessionParam = searchParams.get('session')
    if (sessionParam && sessionParam !== activeSessionId) {
      const found = ownerSessions.find(session => session.id === sessionParam)
      if (found) {
        setActiveSessionId(sessionParam)
      }
    } else if (!sessionParam && activeSessionId) {
      setActiveSessionId(null)
    }
  }, [searchParams, ownerSessions, activeSessionId])

  const handleSelectSession = React.useCallback(
    (sessionId: string | null) => {
      setActiveSessionId(sessionId)
      if (!canEdit) {
        if (sessionId) {
          router.push(`/agents/${agent.id}/conversations/${sessionId}`)
          return
        }
        router.push(`/agents/${agent.id}/conversations/new`)
        return
      }
      if (sessionId) {
        router.push(`/agents/${agent.id}?tab=ask&session=${sessionId}`)
        return
      }
      router.push(`/agents/${agent.id}?tab=ask`)
    },
    [agent.id, router, canEdit]
  )

  const handleOpenConversation = React.useCallback(
    (conversation: VibeAgentConversation) => {
      setSelectedConversation(conversation)
    },
    []
  )

  const [newThread, setNewThread] = React.useState(0)
  const handleNewChat = React.useCallback(() => {
    setNewThread(n => n + 1)
    setActiveSessionId(null)
    if (!canEdit) {
      router.push(`/agents/${agent.id}/conversations/new`)
      return
    }
    router.push(`/agents/${agent.id}?tab=ask`)
  }, [agent.id, router, canEdit])

  const handleRefreshSummaries = React.useCallback(async () => {
    setRefreshingSummaries(true)
    try {
      await fetch(`/api/agents/${agent.id}/conversations/refresh-summaries`, {
        method: 'POST'
      })
      router.refresh()
    } finally {
      setRefreshingSummaries(false)
    }
  }, [agent.id, router])

  const showAskHistory = canEdit && activeTab === 'ask' && !selectedConversation

  const sidebar = React.useMemo(
    () => (
      <DashboardSidebar>
        {/* Agent Info */}
        <div className="mb-4 rounded-xl border border-[#e4e3e3] bg-[#e6ede6]/40 p-4 dark:border-[#344348] dark:bg-[#344348]/40">
          <h3 className="truncate font-sans text-base font-medium tracking-tight text-[#222f30] dark:text-[#f5f8f7]">
            {agent.name}
          </h3>
        </div>

        {!canEdit && (
          <div className="mb-4 rounded-lg border border-dashed border-[#e4e3e3] bg-[#e6ede6]/30 px-4 py-3 text-sm text-[#445e5f] dark:border-[#344348] dark:bg-[#344348]/20 dark:text-[#6f7f80]">
            Read-only (ask a tenant admin to edit)
          </div>
        )}

        {!canEdit && <Button onClick={handleNewChat}>Chat</Button>}
        {/* Visitor Chat History */}
        {canEdit && !showAskHistory && (
          <DashboardSidebarSection
            title="Visitor Chat History"
            action={
              <Button
                size="sm"
                variant="secondary"
                className="size-7 rounded-full p-0"
                onClick={handleRefreshSummaries}
                disabled={refreshingSummaries}
                title="Refresh summaries"
                aria-label="Refresh summaries"
              >
                <IconRefresh
                  className={
                    refreshingSummaries ? 'size-3.5 animate-spin' : 'size-3.5'
                  }
                />
              </Button>
            }
          >
            {visitorSessions.length === 0 && (
              <div className="rounded-lg border border-dashed border-[#e4e3e3] px-3 py-2 text-sm text-[#6f7f80] dark:border-[#344348]">
                No visitor chats yet.
              </div>
            )}
            <HistoryList
              key={agent.id + visitorSessions[0]?.updatedAt + stats.total}
              initial={visitorSessions.slice(0, 5)}
              total={stats.total}
              agentId={agent.id}
              active={selectedConversation?.id}
              select={handleOpenConversation}
              remove={setDeletingConversationId}
            />
          </DashboardSidebarSection>
        )}

        {/* Handoff Conversations */}
        {canEdit && !showAskHistory && handoffConversations.length > 0 && (
          <DashboardSidebarSection title="Handoff Conversations">
            {handoffConversations.map(session => {
              const label = getConversationPreview(
                session.messages,
                session.summary
              )
              const sourceAgent = session.handoffChain?.at(-1)
              const isSelected = selectedConversation?.id === session.id

              return (
                <DashboardSidebarItem
                  key={session.id}
                  active={isSelected}
                  className={
                    isSelected ? undefined : 'bg-[#f5f8f7] dark:bg-[#192425]'
                  }
                  onClick={() => handleOpenConversation(session)}
                >
                  <div className="flex items-center gap-2">
                    <div className="truncate font-medium" title={label}>
                      {label}
                    </div>
                    {sourceAgent && (
                      <span className="inline-flex shrink-0 items-center rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                        From {sourceAgent.fromAgentName}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-gray-secondary">
                    Updated {formatDate(session.updatedAt)}
                  </div>
                </DashboardSidebarItem>
              )
            })}
          </DashboardSidebarSection>
        )}

        {(!canEdit || showAskHistory) && (
          <DashboardSidebarSection
            title="My Chat History"
            action={
              <button
                onClick={handleNewChat}
                data-mobile-menu-close="true"
                className="flex size-5 items-center justify-center rounded text-xs text-[#6f7f80] transition-colors hover:text-[#222f30] dark:hover:text-[#f5f8f7]"
                aria-label="New conversation"
              >
                +
              </button>
            }
          >
            <HistoryList
              initial={ownerSessions.filter(s => s.messages.length)}
              agentId={agent.id}
              active={activeSessionId ?? undefined}
              select={s => handleSelectSession(s.id)}
            />
          </DashboardSidebarSection>
        )}
      </DashboardSidebar>
    ),
    [
      activeSessionId,
      showAskHistory,
      agent.id,
      agent.name,
      agentPageShell?.isSidebarOpen,
      canEdit,
      handleNewChat,
      handleOpenConversation,
      handleRefreshSummaries,
      handleSelectSession,
      handoffConversations,
      ownerSessions,

      refreshingSummaries,
      router,
      searchParams,
      selectedConversation?.id,
      setAgentSidebarOpen,
      stats.total,
      visitorSessions,
      setDeletingConversationId
    ]
  )

  React.useEffect(() => {
    setSecondarySidebar(sidebar)
    return () => {
      setSecondarySidebar(null)
    }
  }, [setSecondarySidebar, sidebar])

  return (
    <>
      <DashboardLayout sidebar={!isSidebarOpen ? sidebar : undefined}>
        {selectedConversation ? (
          <div className="h-full overflow-hidden bg-[#f7f7f5] dark:bg-[#222f30]">
            <ConversationView
              conversation={selectedConversation}
              onClose={() => {
                setSelectedConversation(null)
                if (visitorId)
                  router.replace(`/agents/${agent.id}?tab=overview`)
              }}
              agentId={agent.id}
              agentName={agent.name}
              canReply={
                canEdit &&
                !!selectedConversation.externalId?.startsWith('chatwoot:')
              }
              canDelete={canEdit}
              onConversationUpdate={() => router.refresh()}
              onDelete={() =>
                setDeletingConversationId(selectedConversation.id)
              }
            />
          </div>
        ) : agentPageShell?.isSidebarOpen && canEdit ? (
          activeTab === 'editor' ? (
            <div className="h-full bg-[#f7f7f5] dark:bg-[#222f30]">
              <AgentFocusView
                agent={agent}
                share={share}
                canEdit={canEdit}
                onSwitchToAdvanced={(tab = 'setup') => {
                  router.push(`/agents/${agent.id}?tab=${tab}`)
                }}
              />
            </div>
          ) : (
            <div className="h-full min-w-0 overflow-y-auto bg-[#f7f7f5] p-4 md:p-6 dark:bg-[#222f30]">
              <AgentDashboardTabs
                newChat={handleNewChat}
                agent={agent}
                share={share}
                canEdit={canEdit}
                ask={
                  <AgentAskChat
                    key={newThread}
                    agent={agent}
                    ownerId={ownerId}
                    ownerSessions={ownerSessions}
                  />
                }
                onOpenConversation={handleOpenConversation}
                defaultTab={activeTab || 'overview'}
                onSwitchToFocus={() => {
                  router.push(`/agents/${agent.id}?tab=editor`)
                }}
              />
            </div>
          )
        ) : canEdit && agentPageShell && (activeTab || wantsEditor) ? (
          // Wait for the shell before exposing controls that would be remounted.
          <div role="status" className="p-6 text-sm text-muted-foreground">
            Loading agent…
          </div>
        ) : canEdit ? (
          <AgentAskChat
            agent={agent}
            ownerId={ownerId}
            ownerSessions={ownerSessions}
          />
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
            <div className="rounded-xl border border-[#e4e3e3] bg-[#f5f8f7] p-6 dark:border-[#344348] dark:bg-[#192425]">
              <h1 className="font-sans text-xl font-medium tracking-tight text-[#222f30] dark:text-[#f5f8f7]">
                Read-only access
              </h1>
              <p className="mt-2 text-sm text-[#445e5f] dark:text-[#6f7f80]">
                Analytics and configuration are available to the agent owner and
                tenant admins.
              </p>
              <div className="mt-4 flex gap-2">
                <Button
                  onClick={() => {
                    if (activeSessionId) {
                      router.push(
                        `/agents/${agent.id}/conversations/${activeSessionId}`
                      )
                      return
                    }
                    router.push(`/agents/${agent.id}/conversations/new`)
                  }}
                >
                  Open chat
                </Button>
              </div>
            </div>
          </div>
        )}
      </DashboardLayout>

      <AlertDialog
        open={!!deletingConversationId}
        onOpenChange={open => {
          if (!open) setDeletingConversationId(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete this visitor conversation and its
              associated data. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={isDeleting}
              className="bg-red-600 hover:bg-red-700"
              onClick={e => {
                e.preventDefault()
                handleDeleteConversation()
              }}
            >
              {isDeleting ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function groupDate(value: string) {
  const date = new Date(value),
    now = new Date()
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  const age = (day(now) - day(date)) / 86400000
  return age <= 0
    ? 'Today'
    : age === 1
      ? 'Yesterday'
      : age < 7
        ? 'Previous 7 days'
        : age < 30
          ? 'Previous 30 days'
          : date.toLocaleDateString(undefined, {
              month: 'long',
              year: 'numeric'
            })
}

function HistoryList({
  initial,
  total,
  agentId,
  active,
  select,
  remove
}: {
  initial: VibeAgentConversation[]
  total?: number
  agentId: string
  active?: string
  select: (s: VibeAgentConversation) => void
  remove?: (id: string) => void
}) {
  const [more, setMore] = React.useState<VibeAgentConversation[]>([])
  const [page, setPage] = React.useState(0)
  const [loaded, setLoaded] = React.useState(0)
  const end = React.useRef<HTMLButtonElement>(null)
  const { data, loading, failed, refresh } =
    useDirectoryPage<VibeAgentConversation>(
      page
        ? `/api/agents/${agentId}/conversations?view=visitors&page=${page}`
        : null
    )
  React.useEffect(() => {
    if (!data) return
    setMore(prev => [...prev, ...data.items])
    setLoaded(page)
  }, [data, page])
  const hasMore = !!total && (loaded + 1) * 5 < (data?.total ?? total)
  React.useEffect(() => {
    if (!end.current || !hasMore || page !== loaded) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setPage(loaded + 1)
    })
    observer.observe(end.current)
    return () => observer.disconnect()
  }, [hasMore, page, loaded])
  const rows = Array.from(
    new Map([...initial, ...more].map(s => [s.id, s])).values()
  )
  return (
    <div className="min-w-0 space-y-0.5">
      {rows.map((session, index) => {
        const label = getConversationPreview(
          session.messages,
          session.summary,
          'Untitled conversation'
        )
        const date = groupDate(session.updatedAt)
        return (
          <React.Fragment key={session.id}>
            {(!index || groupDate(rows[index - 1].updatedAt) !== date) && (
              <h4 className="px-2 pt-3 pb-1 text-xs font-medium text-muted-foreground">
                {date}
              </h4>
            )}
            <div
              className={
                'group flex items-center rounded-xl hover:bg-muted ' +
                (active === session.id ? 'bg-muted' : '')
              }
            >
              <button
                type="button"
                className="min-w-0 flex-1 truncate px-2 py-2.5 text-left font-switzer text-sm"
                title={label}
                data-mobile-menu-close="true"
                onClick={() => select(session)}
              >
                {label}
              </button>
              {session.handedOff && <span className="text-xs">Handoff</span>}
              {remove && (
                <button
                  type="button"
                  className="p-2 text-muted-foreground hover:text-red-500 focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
                  aria-label="Delete conversation"
                  onClick={() => remove(session.id)}
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
          </React.Fragment>
        )
      })}
      {hasMore && (
        <button
          ref={end}
          type="button"
          className="w-full py-2 text-xs text-muted-foreground"
          disabled={loading}
          onClick={() => (failed ? refresh() : setPage(loaded + 1))}
        >
          {failed ? 'Retry' : loading ? 'Loading…' : 'Load older chats'}
        </button>
      )}
    </div>
  )
}
