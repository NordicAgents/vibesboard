'use client'

import { replyMarker, replySuggestions } from '@vibesboard/ai/reply-suggestions'

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { useCompatChat } from '@/lib/hooks/use-compat-chat'
import { type Message } from '@vibesboard/contracts'
import { ChevronRight } from 'lucide-react'

import { type AgentMode, type PublicAgent } from '@vibesboard/contracts'
import {
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel
} from '@/components/ui/alert-dialog'
import { cn } from '@vibesboard/utils'
import { ChatList } from '@/components/chat-list'
import { AppointmentPicker } from './appointment-picker'
import { ChatPanel } from '@/components/chat-panel'
import {
  ChatErrorBanner,
  chatErrorFromResponse,
  type ChatError
} from '@/components/chat-error'
import { EmptyScreen } from '@/components/empty-screen'
import { nanoid } from '@vibesboard/utils'

// Completion signal markers (must match server-side)
const COMPLETION_MARKERS = {
  COLLECTION_COMPLETE: '[COLLECTION_COMPLETE]',
  INFO_COMPLETE: '[INFO_COMPLETE]',
  CHAT_COMPLETE_REGEX: /<!--CHAT_COMPLETE:\s*(\{[\s\S]*?\})\s*-->/,
  SUGGESTIONS_REGEX: replyMarker,
  AGENT_HANDOFF_REGEX: /<!--AGENT_HANDOFF:(\{.*?\})-->/,
  HANDOFF_TO_AGENT_MARKER: /\[HANDOFF_TO_AGENT:[a-zA-Z0-9_-]+\]/
}

const HANDOFF_INDICATOR_PREFIX = '__handoff_indicator__'
const HANDOFF_CONTINUE_PREFIX = '__handoff_continue__'

interface HandoffChainEntry {
  agentId: string
  agentName: string
}

interface AgentChatProps {
  // Accepts the public DTO; a full VibeAgent (dashboard) is structurally
  // assignable, so authenticated callers keep passing the whole object.
  agent: PublicAgent
  endpoint: string
  conversationId?: string
  initialMessages?: Message[]
  className?: string
  onChatComplete?: (messages?: Message[], conversationId?: string) => void
  agentAvatarGradient?: string
  agentAvatarInitial?: string
  agentLogoUrl?: string | null
  embed?: boolean
  /** Sent with every message; the website widget proves who is chatting here. */
  requestHeaders?: Record<string, string>
  /** Lets the parent keep the visitor token when cookies are blocked. */
  onVisitorToken?: (token: string) => void
}

const AUTO_START_PREFIX = '__auto_start__'

export function AgentChat({
  agent,
  endpoint,
  conversationId: initialConversationId,
  initialMessages,
  className,
  onChatComplete,
  agentAvatarGradient = 'from-violet-400 to-purple-500',
  agentAvatarInitial = 'A',
  agentLogoUrl,
  embed,
  requestHeaders,
  onVisitorToken
}: AgentChatProps) {
  const [conversationId, setConversationId] = useState<string | undefined>(
    initialConversationId
  )
  const [agentMode, setAgentMode] = useState<AgentMode>(
    agent.mode || 'provider'
  )
  const [closing, setClosing] = useState(false)
  const [closeError, setCloseError] = useState(false)
  const [sessionLimitReached, setSessionLimitReached] = useState(false)
  const [isAgentDisabled, setIsAgentDisabled] = useState(
    !!(
      agent.maxAgentResponses &&
      (agent.totalResponseCount ?? 0) >= agent.maxAgentResponses
    )
  )
  const repliesBlocked = isAgentDisabled || sessionLimitReached
  const [chatError, setChatError] = useState<ChatError | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  // Handoff state
  const [handoffChain, setHandoffChain] = useState<HandoffChainEntry[]>([])
  const [handoffAgentId, setHandoffAgentId] = useState<string | undefined>()
  const handoffProcessedRef = useRef<Set<string>>(new Set())

  const quickSuggestionsMode = agent.quickSuggestionsMode ?? 'off'
  const quickSuggestionsCount = agent.quickSuggestionsCount ?? 4

  const chatKey = useMemo(
    () => initialConversationId ?? nanoid(),
    [initialConversationId]
  )
  // Opening a chat is a local read in both modes. The first request comes
  // from the visitor and carries this greeting as conversation context.
  const messagesToUse = useMemo<Message[]>(() => {
    if (initialMessages?.length) return initialMessages
    return [
      {
        id: `${chatKey}-greeting`,
        role: 'assistant',
        content:
          agent.greetingText ||
          (agent.mode === 'collector'
            ? 'Hi! What would you like to share?'
            : 'Hi! How can I help you today?')
      }
    ]
  }, [initialMessages, chatKey, agent.greetingText, agent.mode])

  const responseFailed = useRef(false)
  const {
    messages: rawMessages,
    append,
    reload,
    stop,
    isLoading,
    input,
    setInput
  } = useCompatChat({
    id: chatKey,
    api: endpoint,
    streamProtocol: 'text',
    body: {
      conversationId,
      ...(embed ? { embed: true } : {}),
      ...(handoffAgentId ? { handoffAgentId } : {})
    },
    headers: requestHeaders,
    initialMessages: messagesToUse,
    onResponse(response: Response) {
      // Present on failures too, so trying again continues the same chat.
      const headerId = response.headers.get('x-conversation-id')
      if (headerId) {
        setConversationId(headerId)
      }
      const visitorToken = response.headers.get('x-visitor-token')
      if (visitorToken) {
        onVisitorToken?.(visitorToken)
      }
      responseFailed.current = !response.ok
      if (!response.ok) {
        const status = response.status
        response
          .clone()
          .json()
          .then(data => {
            // The agent hitting its lifetime cap has its own dedicated
            // banner and disables the composer, so it is not an error.
            if (status === 403 && data?.code === 'AGENT_LIMIT_REACHED') {
              setIsAgentDisabled(true)
              return
            }
            setChatError(chatErrorFromResponse(status, data))
          })
          .catch(() => {
            // Non-JSON body (a proxy error page, an empty 502) still has to
            // surface — the status alone is enough to say something useful.
            setChatError(chatErrorFromResponse(status, null))
          })
        return
      }
      setChatError(null)
      const modeHeader = response.headers.get(
        'x-agent-mode'
      ) as AgentMode | null
      if (modeHeader) {
        setAgentMode(modeHeader)
      }
      const remaining = response.headers.get('x-remaining-responses')
      setSessionLimitReached(
        remaining !== null && remaining !== '' && Number(remaining) <= 0
      )
      const maxAgentRespHeader = response.headers.get('x-max-agent-responses')
      const totalRespHeader = response.headers.get('x-total-response-count')
      if (maxAgentRespHeader && totalRespHeader) {
        const maxAgent = parseInt(maxAgentRespHeader, 10)
        const totalResp = parseInt(totalRespHeader, 10)
        if (maxAgent && totalResp >= maxAgent) {
          setIsAgentDisabled(true)
        }
      }
    },
    onError(_error: Error) {
      // The server answered with a reason, which onResponse already shows.
      if (responseFailed.current) {
        responseFailed.current = false
        return
      }
      // Fires for transport-level failures onResponse never sees: the fetch
      // rejecting outright, or the stream throwing partway through. The
      // error's own message is SDK-internal, so it is deliberately not shown.
      setChatError({
        message: 'The connection dropped before the reply finished.',
        retryable: true
      })
    }
  })

  // Sending anything new clears a previous failure, so a stale banner can't
  // sit above a conversation that has since recovered.
  const appendMessage = useCallback(
    (message: Parameters<typeof append>[0], opts?: unknown) => {
      setChatError(null)
      return append(message, opts)
    },
    [append]
  )

  // Detect agent handoff markers and trigger continuation
  useEffect(() => {
    if (isLoading || rawMessages.length === 0) return

    const lastAssistant = [...rawMessages]
      .reverse()
      .find(m => m.role === 'assistant')

    if (!lastAssistant?.content) return

    const handoffMatch = lastAssistant.content.match(
      COMPLETION_MARKERS.AGENT_HANDOFF_REGEX
    )
    if (!handoffMatch) return

    // Prevent processing the same handoff twice
    if (handoffProcessedRef.current.has(lastAssistant.id)) return
    handoffProcessedRef.current.add(lastAssistant.id)

    try {
      const meta = JSON.parse(handoffMatch[1]) as {
        targetAgentId: string
        targetAgentName: string
      }

      const frame = window.requestAnimationFrame(() => {
        // Update handoff chain.
        setHandoffChain(prev => [
          ...prev,
          { agentId: meta.targetAgentId, agentName: meta.targetAgentName }
        ])
        setHandoffAgentId(meta.targetAgentId)

        // Auto-send a continuation message to trigger the target agent,
        // then clear handoffAgentId so subsequent messages don't re-trigger
        // the continuation path on the server.
        setTimeout(() => {
          append({
            id: `${HANDOFF_CONTINUE_PREFIX}${nanoid()}`,
            role: 'user',
            content: 'Continue'
          }).then(() => {
            setHandoffAgentId(undefined)
          })
        }, 500)
      })
      return () => window.cancelAnimationFrame(frame)
    } catch {
      // Invalid handoff metadata, ignore
    }
  }, [rawMessages, isLoading, append])

  // Clean completion markers from messages for display, insert handoff indicators
  const messages = useMemo(() => {
    const cleaned: Message[] = []

    for (const m of rawMessages) {
      // Skip auto-start messages
      if (m.id?.startsWith(AUTO_START_PREFIX)) continue
      if (m.id?.startsWith(HANDOFF_CONTINUE_PREFIX)) continue

      if (m.role === 'assistant' && m.content) {
        // Check for handoff metadata to insert indicator
        const handoffMatch = m.content.match(
          COMPLETION_MARKERS.AGENT_HANDOFF_REGEX
        )

        let cleanedContent = m.content
          .replace(COMPLETION_MARKERS.COLLECTION_COMPLETE, '')
          .replace(COMPLETION_MARKERS.INFO_COMPLETE, '')
          .replace(COMPLETION_MARKERS.CHAT_COMPLETE_REGEX, '')
          .replace(COMPLETION_MARKERS.SUGGESTIONS_REGEX, '')
          .replace(COMPLETION_MARKERS.AGENT_HANDOFF_REGEX, '')
          .replace(COMPLETION_MARKERS.HANDOFF_TO_AGENT_MARKER, '')
          .trim()

        if (cleanedContent !== m.content) {
          cleaned.push({ ...m, content: cleanedContent })
        } else {
          cleaned.push(m)
        }

        // Insert a handoff indicator message after this assistant message
        if (handoffMatch) {
          try {
            const meta = JSON.parse(handoffMatch[1])
            cleaned.push({
              id: `${HANDOFF_INDICATOR_PREFIX}${m.id}`,
              role: 'system',
              content: meta.targetAgentName
            })
          } catch {
            // ignore
          }
        }
      } else {
        cleaned.push(m)
      }
    }

    return cleaned
  }, [rawMessages])

  const quickSuggestions = useMemo(() => {
    if (quickSuggestionsMode === 'off') return []
    if (isLoading || repliesBlocked) return []
    if (input.trim().length) return []

    const lastAssistant = [...rawMessages]
      .reverse()
      .find(m => m.role === 'assistant' && typeof m.content === 'string')

    const content = lastAssistant?.content ?? ''
    const suggestions = replySuggestions(content, quickSuggestionsCount)
    if (!suggestions.length) return []

    if (quickSuggestionsMode === 'always') {
      return suggestions
    }

    const userMessageCount = rawMessages.filter(
      (m: { role: string; id?: string }) =>
        m.role === 'user' &&
        !m.id?.startsWith(AUTO_START_PREFIX) &&
        !m.id?.startsWith(HANDOFF_CONTINUE_PREFIX)
    ).length
    const isStart = userMessageCount <= 1

    const cleanedAssistantContent = content
      .replace(COMPLETION_MARKERS.COLLECTION_COMPLETE, '')
      .replace(COMPLETION_MARKERS.INFO_COMPLETE, '')
      .replace(COMPLETION_MARKERS.CHAT_COMPLETE_REGEX, '')
      .replace(COMPLETION_MARKERS.SUGGESTIONS_REGEX, '')
      .trim()

    const assistantAskedQuestion = /\?/.test(cleanedAssistantContent)

    if (agentMode === 'collector' || isStart || assistantAskedQuestion) {
      return suggestions
    }

    return []
  }, [
    quickSuggestionsMode,
    quickSuggestionsCount,
    rawMessages,
    agentMode,
    isLoading,
    repliesBlocked,
    input
  ])

  const lastMessageContent = messages[messages.length - 1]?.content ?? ''

  // Auto-scroll only the chat history container. Using a viewport-level
  // scroll anchor here can move the fixed public chat shell away from the
  // bottom after streaming responses grow.
  useEffect(() => {
    const scrollElement = scrollRef.current
    if (!scrollElement) return

    const frame = window.requestAnimationFrame(() => {
      scrollElement.scrollTo({
        top: scrollElement.scrollHeight,
        behavior: isLoading ? 'auto' : 'smooth'
      })
    })

    return () => window.cancelAnimationFrame(frame)
  }, [messages.length, lastMessageContent, isLoading])

  return (
    <div
      className={cn(
        'grid h-full min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden',
        className
      )}
    >
      {onChatComplete && (
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Close this chat?</AlertDialogTitle>
            <AlertDialogDescription>
              {input.trim()
                ? 'Your unsent message will be lost.'
                : 'You can start a new conversation anytime.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {closeError && (
            <p role="alert" className="text-sm text-destructive">
              Could not close the chat. Please try again.
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={closing}
              onClick={() => setCloseError(false)}
            >
              Keep chatting
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={closing || isLoading}
              onClick={async event => {
                event.preventDefault()
                setClosing(true)
                setCloseError(false)
                try {
                  if (conversationId) {
                    const res = await fetch(
                      `/api/public/agents/${agent.id}/conversations/${conversationId}`,
                      {
                        method: 'PATCH',
                        headers: {
                          ...requestHeaders,
                          'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({ action: 'close' })
                      }
                    )
                    if (!res.ok) throw new Error('Close failed')
                  }
                  onChatComplete(messages, conversationId)
                } catch {
                  setClosing(false)
                  setCloseError(true)
                }
              }}
            >
              {isLoading
                ? 'Finishing reply…'
                : closing
                  ? 'Closing…'
                  : 'End chat'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
      {/* Handoff breadcrumb trail */}
      {handoffChain.length > 0 && (
        <div className="row-start-1 flex items-center gap-1 border-b border-border bg-bg-surface px-4 py-2 text-xs text-text-secondary">
          <span>{agent.name}</span>
          {handoffChain.map((h, i) => (
            <Fragment key={h.agentId}>
              <ChevronRight className="size-3" />
              <span
                className={
                  i === handoffChain.length - 1
                    ? 'font-medium text-text-primary'
                    : ''
                }
              >
                {h.agentName}
              </span>
            </Fragment>
          ))}
        </div>
      )}

      {/* Scrollable messages area — full width, messages centered in column */}
      <div
        ref={scrollRef}
        className="row-start-2 min-h-0 overflow-y-auto overscroll-contain bg-[#f7f7f5] dark:bg-[#222f30]"
        style={{
          scrollbarWidth: 'thin',
          scrollbarColor: '#e4e3e3 transparent'
        }}
      >
        {messages.length ? (
          <div className="mx-auto w-full max-w-[760px]">
            <ChatList
              messages={messages}
              isLoading={isLoading}
              agentAvatarGradient={agentAvatarGradient}
              agentAvatarInitial={agentAvatarInitial}
              agentLogoUrl={agentLogoUrl}
              handoffIndicatorPrefix={HANDOFF_INDICATOR_PREFIX}
            />
          </div>
        ) : (
          <EmptyScreen setInput={setInput} />
        )}
      </div>

      {/* Input panel */}
      <div className="row-start-3 min-h-0">
        {chatError && (
          <div className="mx-auto w-full max-w-[760px] px-4 pb-2">
            <ChatErrorBanner
              error={chatError}
              onRetry={() => {
                setChatError(null)
                reload()
              }}
              onDismiss={() => setChatError(null)}
            />
          </div>
        )}
        {agent.appointments &&
          endpoint.startsWith('/api/public/') &&
          !handoffAgentId &&
          !repliesBlocked && (
            <AppointmentPicker
              requestHeaders={requestHeaders}
              onVisitorToken={onVisitorToken}
              agentId={agent.id}
              config={agent.appointments}
              embed={embed}
              disabled={isLoading}
            />
          )}
        <ChatPanel
          isLoading={isLoading}
          stop={stop}
          append={appendMessage}
          reload={reload}
          messages={messages}
          input={input}
          setInput={setInput}
          isAgentDisabled={isAgentDisabled}
          sessionLimitReached={sessionLimitReached}
          quickSuggestions={quickSuggestions}
        />
      </div>
    </div>
  )
}
