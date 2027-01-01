'use client'

import { useDirectoryPage } from './use-directory-page'
export type VisitorStats = {
  total: number
  answered: number
  visitors: number
}
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  ChevronRight,
  ChevronLeft,
  Download,
  RefreshCw,
  Search,
  History,
  Inbox
} from 'lucide-react'
import type {
  VibeAgent,
  VibeAgentConversation as Session
} from '@vibesboard/contracts'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog'
import { cn, formatDate } from '@vibesboard/utils'

type Props = {
  agent: VibeAgent

  open: (session: Session) => void
}
function title(s: Session) {
  const answers = s.collectorResponse?.answers ?? {}
  return (
    Object.entries(answers).find(([key]) =>
      /^(full |first |visitor |customer )?name$/i.test(key)
    )?.[1] ||
    s.summary ||
    s.messages.find(m => m.role === 'user')?.content ||
    'Visitor'
  )
}
function Refresh({ reload }: { reload?: () => void }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      size="sm"
      variant="ghost"
      title="Refresh activity"
      aria-label="Refresh activity"
      onClick={() =>
        start(() => {
          reload?.()
          router.refresh()
        })
      }
    >
      <RefreshCw className={cn('size-4', pending && 'animate-spin')} />
    </Button>
  )
}
export function AgentConversations({ agent, open }: Props) {
  const collector = agent.mode === 'collector'
  const view = (s: Session) =>
    collector && s.collectorResponse ? setSelected(s.id) : open(s)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string>()
  const [page, setPage] = useState(0)
  const size = 10
  const params = new URLSearchParams({ q: query })
  const base = `/api/agents/${agent.id}/conversations?${params}`
  const { data, loading, failed, refresh } = useDirectoryPage<Session>(
    base + '&view=responses&page=' + page
  )
  const visibleRows = data?.items ?? []
  const total = data?.total ?? 0
  const current = visibleRows.find(s => s.id === selected)
  const fields = [
    ...new Set([
      ...(agent.collectionFields ?? [])
        .slice()
        .sort((a, b) => a.order - b.order)
        .map(f => f.label),
      ...visibleRows.flatMap(s =>
        Object.keys(s.collectorResponse?.answers ?? {})
      )
    ])
  ]
  const pages = Math.ceil(total / size)
  const offset = data?.offset ?? 0
  const index = offset / size
  function download() {
    window.location.assign(base + '&view=csv')
  }
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">
          Conversations{' '}
          <span className="text-sm font-normal text-muted-foreground">
            ({loading ? '…' : total})
          </span>
        </h2>
        <Refresh reload={refresh} />
        {collector && (
          <Button
            className="ml-auto gap-2"
            variant="outline"
            disabled={!total}
            onClick={download}
          >
            <Download className="size-4" />
            Export CSV
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <label className="flex min-w-0 flex-1 basis-48 items-center gap-2 rounded-xl border border-border bg-card px-3 focus-within:ring-2 focus-within:ring-primary">
          <Search className="size-4 text-muted-foreground" />
          <input
            type="search"
            aria-label={
              collector ? 'Search names or answers' : 'Search conversations'
            }
            placeholder={
              collector ? 'Search names or answers' : 'Search conversations'
            }
            className="h-11 w-full min-w-0 bg-transparent text-sm outline-none"
            value={query}
            onChange={e => {
              setPage(0)
              setQuery(e.target.value)
            }}
          />
        </label>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        {loading ? (
          <p role="status" className="p-8 text-center text-sm">
            Loading conversations…
          </p>
        ) : failed ? (
          <button className="p-6" onClick={refresh}>
            Couldn’t load conversations. Retry
          </button>
        ) : !total ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            <Inbox className="mx-auto mb-2 size-6" />
            {query.trim()
              ? 'No matching conversations.'
              : 'Visitor chats will appear here after the first message.'}
          </div>
        ) : (
          <>
            <div className="divide-y divide-border md:hidden">
              {visibleRows.map(s => (
                <button
                  type="button"
                  key={s.id}
                  onClick={() => view(s)}
                  className="flex w-full items-center gap-2 p-4 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {title(s)}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {Object.values(s.collectorResponse?.answers ?? {})
                        .filter(value => value !== title(s))
                        .join(' · ') || formatDate(s.updatedAt)}
                    </span>
                  </span>

                  <ChevronRight className="size-4" />
                </button>
              ))}
            </div>
            <table className="hidden w-full text-left text-sm md:table">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  {[
                    ...(fields.length ? fields.slice(0, 3) : ['Conversation']),

                    'Last activity',
                    ''
                  ].map((h, i) => (
                    <th
                      className="px-4 py-3 font-medium whitespace-nowrap"
                      key={i}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleRows.map(s => (
                  <tr
                    key={s.id}
                    className="cursor-pointer hover:bg-muted/40"
                    onClick={() => view(s)}
                  >
                    {(fields.length
                      ? fields
                          .slice(0, 3)
                          .map(
                            (f, i) =>
                              s.collectorResponse?.answers[f] ??
                              (!s.collectorResponse && i === 0
                                ? title(s)
                                : undefined)
                          )
                      : [title(s)]
                    ).map((value, i) => (
                      <td key={i} className="max-w-56 truncate p-4">
                        {value || '—'}
                      </td>
                    ))}

                    <td className="px-4 text-xs whitespace-nowrap text-muted-foreground">
                      {formatDate(s.updatedAt)}
                    </td>
                    <td className="px-3">
                      <button
                        className="text-sm font-medium underline-offset-4 hover:underline"
                        type="button"
                        aria-label={'View ' + title(s)}
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
      {pages > 1 && (
        <nav
          aria-label="Conversation pages"
          className="flex flex-wrap items-center justify-between gap-2 text-sm"
        >
          <span aria-live="polite" className="text-muted-foreground">
            {offset + 1}–{offset + visibleRows.length} of {total}
          </span>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              aria-label="Previous page"
              size="icon"
              disabled={!index}
              onClick={() => setPage(index - 1)}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <select
              aria-label="Conversation page"
              className="rounded-xl border border-border bg-card pl-3"
              value={index}
              onChange={e => setPage(Number(e.target.value))}
            >
              {Array.from({ length: pages }, (_, i) => (
                <option key={i} value={i}>
                  Page {i + 1} of {pages}
                </option>
              ))}
            </select>
            <Button
              variant="outline"
              aria-label="Next page"
              size="icon"
              disabled={index + 1 === pages}
              onClick={() => setPage(index + 1)}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </nav>
      )}
      {collector && (
        <p className="text-xs text-muted-foreground">
          CSV includes all matching conversations across pages.
        </p>
      )}
      <Dialog
        open={!!current}
        onOpenChange={v => {
          if (!v) setSelected(undefined)
        }}
      >
        {current && (
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
            <DialogTitle>Collected answers</DialogTitle>
            <DialogDescription>
              {new Date(current.updatedAt).toLocaleString()}
            </DialogDescription>

            <dl className="divide-y divide-border">
              {fields.map(f => (
                <div className="py-2" key={f}>
                  <dt className="text-xs text-muted-foreground">{f}</dt>
                  <dd className="text-sm font-medium break-words">
                    {current.collectorResponse?.answers[f] || 'Not answered'}
                  </dd>
                </div>
              ))}
            </dl>
            {!!current.collectorResponse?.history.length && (
              <section className="space-y-2 rounded-xl bg-muted p-4 text-sm">
                <h3 className="flex items-center gap-2 font-semibold">
                  <History className="size-4" />
                  Correction history
                </h3>
                {current.collectorResponse.history.map((change, i) => (
                  <div key={i} className="break-words">
                    <span className="text-xs text-muted-foreground">
                      {change.field} · {new Date(change.at).toLocaleString()}
                    </span>
                    <p>
                      {change.before} → {change.after}
                    </p>
                  </div>
                ))}
              </section>
            )}
            <Button
              onClick={() => {
                setSelected(undefined)
                open(current)
              }}
            >
              View conversation
            </Button>
          </DialogContent>
        )}
      </Dialog>
    </section>
  )
}
