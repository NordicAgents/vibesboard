'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Textarea from 'react-textarea-autosize'
import {
  ArrowUp,
  Square,
  AlignLeft,
  ListChecks,
  ChartColumn,
  ArrowDown,
  Sparkles
} from 'lucide-react'
import type {
  Message,
  VibeAgent,
  VibeAgentConversation as Session
} from '@vibesboard/contracts'
import { nanoid } from '@vibesboard/utils'
import { ChatList } from '@/components/chat-list'

type Props = { agent: VibeAgent; ownerSessions: Session[]; ownerId: string }
const starters = [
  {
    icon: AlignLeft,
    label: 'Summarize chats',
    prompt:
      'Summarize the main topics in the available visitor chats. Give concrete examples.'
  },
  {
    icon: ListChecks,
    label: 'Find follow-ups',
    prompt:
      'Which visitors might need a follow-up? Explain what is still missing, using their latest answers.'
  },
  {
    icon: ChartColumn,
    label: 'Compare answers',
    prompt:
      'Compare the latest answers in the available chats. Use a table and include a chart if the data supports one.'
  }
]
export function AgentAskChat(props: Props) {
  const session = useSearchParams().get('session')
  const initial = props.ownerSessions.find(s => s.id === session)
  return (
    <AskThread
      key={props.agent.id + ':' + (session ?? 'new')}
      agent={props.agent}
      initial={initial}
    />
  )
}

function AskThread({
  agent,
  initial
}: {
  agent: VibeAgent
  initial?: Session
}) {
  const router = useRouter()
  const [messages, setMessages] = useState<Message[]>(initial?.messages ?? [])
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [away, setAway] = useState(false)
  const request = useRef<AbortController | null>(null)
  const id = useRef(initial?.id)
  const box = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const empty = !messages.length
  const home = `/agents/${agent.id}?tab=ask`
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (log.current && follow.current)
      log.current.scrollTop = log.current.scrollHeight
  }, [messages, busy])
  useEffect(() => {
    const el = log.current
    if (!el || !el.firstElementChild) return
    const resize = new ResizeObserver(() => {
      if (follow.current) el.scrollTop = el.scrollHeight
    })
    resize.observe(el)
    resize.observe(el.firstElementChild)
    return () => resize.disconnect()
  }, [empty])
  async function send(value: string) {
    const question = value.trim()
    if (!question || request.current) return
    const controller = new AbortController()
    request.current = controller
    const pending: Message[] = [
      ...messages,
      { role: 'user', id: nanoid(), content: question }
    ]
    setMessages(pending)
    setInput('')
    setError('')
    setBusy(true)
    follow.current = true
    setAway(false)
    try {
      const response = await fetch(
        `/api/agents/${agent.id}/conversations/ask`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question,
            sessionId: id.current,
            contextConversationId: initial?.askSourceId ?? undefined
          }),
          signal: controller.signal
        }
      )
      if (!response.ok || !response.body)
        throw Error(
          response.status === 429
            ? 'Usage limit reached. Try again later.'
            : 'Couldn’t load an answer. Try again.'
        )
      const next = response.headers.get('x-session-id')
      if (!next) throw Error('Couldn’t open this chat. Try again.')
      id.current = next
      const reader = response.body
        .pipeThrough(new TextDecoderStream())
        .getReader()
      const replyId = nanoid()
      let text = ''
      while (true) {
        const chunk = await reader.read()
        if (controller.signal.aborted) return
        if (chunk.done) break
        text += chunk.value
        setMessages([
          ...pending,
          { id: replyId, role: 'assistant', content: text }
        ])
      }
      if (!text.trim()) throw Error('No answer received. Try again.')
      if (!initial) router.replace(home + '&session=' + next, { scroll: false })
      else router.refresh()
    } catch (e) {
      if (request.current !== controller) return
      setMessages(messages)
      setInput(question)
      setError(
        controller.signal.aborted
          ? 'Stopped. Your question is ready to edit.'
          : e instanceof Error && e.message.includes('Usage limit')
            ? e.message
            : 'Couldn’t finish the answer. Try again.'
      )
    } finally {
      if (request.current === controller) {
        request.current = null
        setBusy(false)
      }
    }
  }
  return (
    <div
      className={
        'relative mx-auto flex min-h-0 w-full flex-1 flex-col font-switzer ' +
        (empty ? 'overflow-y-auto py-3' : '')
      }
    >
      {empty ? (
        <div className="mt-auto mb-6 text-center">
          <div className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl bg-[#e2f1d6] text-[#456b32] dark:bg-[#31463a] dark:text-[#ade37a]">
            <Sparkles className="size-6" />
          </div>
          <h2 className="text-2xl font-semibold tracking-tight text-balance sm:text-4xl">
            What would you like to know?
          </h2>
          <p className="mt-2 text-sm text-muted-foreground sm:text-base">
            Explore what visitors asked, what they shared, and who needs a
            reply.
          </p>
        </div>
      ) : (
        <>
          <div className="relative min-h-0 flex-1">
            <div
              ref={log}
              role="log"
              aria-label="Ask AI messages"
              tabIndex={0}
              className="h-full overflow-y-auto overscroll-contain outline-none [overflow-anchor:none]"
              onScroll={e => {
                const el = e.currentTarget
                follow.current =
                  el.scrollHeight - el.scrollTop - el.clientHeight < 60
                setAway(!follow.current)
              }}
            >
              <div className="mx-auto max-w-3xl pb-8">
                <ChatList
                  variant="ask"
                  messages={messages}
                  isLoading={busy && messages.at(-1)?.role === 'user'}
                />
              </div>
              {busy && (
                <span role="status" className="sr-only">
                  Answering…
                </span>
              )}
            </div>
            {away && (
              <button
                aria-label="Jump to latest"
                className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-border bg-card p-2 shadow-md hover:bg-muted"
                onClick={() => {
                  if (log.current)
                    log.current.scrollTop = log.current.scrollHeight
                }}
              >
                <ArrowDown className="size-4" />
              </button>
            )}
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="my-2 text-sm">
          {error}
        </p>
      )}
      <form
        className="mx-auto w-full max-w-3xl shrink-0 rounded-[26px] border border-border bg-card p-2.5 shadow-md transition-colors focus-within:border-[#86a38e]"
        onSubmit={e => {
          e.preventDefault()
          void send(input)
        }}
      >
        <Textarea
          ref={box}
          minRows={empty ? 2 : 1}
          maxRows={5}
          maxLength={2000}
          data-testid="chat-input"
          aria-label="Ask about visitor conversations"
          placeholder={
            empty ? 'Ask about your visitor conversations…' : 'Ask a follow-up…'
          }
          value={input}
          readOnly={busy}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault()
              void send(input)
            }
          }}
          className="block w-full resize-none bg-transparent px-2 py-1 text-base outline-none placeholder:text-muted-foreground"
        />
        <div className="mt-2 flex items-center justify-end gap-2">
          {input.length > 1800 && (
            <span className="text-xs">{2000 - input.length}</span>
          )}
          {busy ? (
            <button
              key="stop"
              type="button"
              aria-label="Stop generating"
              className="grid size-10 place-items-center rounded-full bg-foreground text-background"
              onClick={() => request.current?.abort()}
            >
              <Square className="size-4 fill-current" />
            </button>
          ) : (
            <button
              key="send"
              type="submit"
              disabled={!input.trim()}
              aria-label="Send message"
              className="grid size-10 shrink-0 place-items-center rounded-full bg-[#a7e26e] text-[#192425] hover:brightness-105 disabled:bg-muted disabled:text-muted-foreground"
            >
              <ArrowUp className="size-5" />
            </button>
          )}
        </div>
      </form>
      {empty ? (
        <div className="mt-4 mb-auto flex flex-wrap justify-center gap-2">
          {starters.map(({ label, icon: Icon, prompt }) => (
            <button
              key={label}
              type="button"
              className="flex items-center gap-2 rounded-full border border-border px-3 py-2 text-sm hover:bg-card"
              onClick={() => {
                setInput(prompt)
                box.current?.focus()
              }}
            >
              <Icon className="size-4 text-muted-foreground" />
              {label}
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-center text-xs text-muted-foreground">
          Check important details in the original chats.
        </p>
      )}
    </div>
  )
}
