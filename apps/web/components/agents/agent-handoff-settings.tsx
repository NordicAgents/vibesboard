'use client'

import { useState } from 'react'
import { useDirectoryPage } from './use-directory-page'
import { ArrowRightLeft, Search } from 'lucide-react'

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTrigger,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import {
  PAGE_SIZE,
  type AgentOption,
  type HandoffAgentModeFilter
} from './agent-handoff-filter'

interface AgentHandoffSettingsProps {
  agentId: string
  handoffTargets: string[]
  onChange: (targets: string[]) => void
  disabled: boolean
}

export function AgentHandoffSettings({
  agentId,
  handoffTargets,
  onChange,
  disabled
}: AgentHandoffSettingsProps) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(0)
  const [onlySelected, setOnlySelected] = useState(false)
  const [draft, setDraft] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [modeFilter, setModeFilter] = useState<HandoffAgentModeFilter>('all')

  const selected = new Set(draft)
  const { data, loading, failed } = useDirectoryPage<AgentOption>(
    open ? `/api/agents/${agentId}/handoff-options` : null,
    JSON.stringify({
      page,
      query,
      mode: modeFilter,
      selected: onlySelected ? draft : undefined
    })
  )
  const agents = data?.items ?? []
  const total = data?.total ?? 0
  const current = (data?.offset ?? 0) / PAGE_SIZE
  const toggleTarget = (id: string) =>
    setDraft(prev =>
      prev.includes(id) ? prev.filter(t => t !== id) : [...prev, id]
    )
  const names = agents
    .filter(a => handoffTargets.includes(a.id))
    .map(a => a.name)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ArrowRightLeft className="size-4" />
          Agent Handoff
        </CardTitle>
        <CardDescription>
          Choose who can take over a conversation.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex items-center justify-between gap-3">
        <p className="truncate text-sm text-muted-foreground">
          {handoffTargets.length === 0
            ? 'No agents selected'
            : names.length === handoffTargets.length && names.length <= 2
              ? names.join(', ')
              : handoffTargets.length + ' selected'}
        </p>
        <Dialog
          open={open}
          onOpenChange={v => {
            if (v) {
              setDraft(handoffTargets)
              setOnlySelected(false)
              setPage(0)
              setQuery('')
              setModeFilter('all')
            }
            setOpen(v)
          }}
        >
          <DialogTrigger asChild>
            <Button disabled={disabled} variant="outline" type="button">
              {handoffTargets.length ? 'Manage agents' : 'Choose agents'}
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
            <DialogTitle>Handoff agents</DialogTitle>
            <DialogDescription>
              Select one or more agents to receive conversations.
            </DialogDescription>
            {failed ? (
              <p role="alert">Couldn’t load agents. Reopen to retry.</p>
            ) : (
              <div className="space-y-3">
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_11rem]">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      type="search"
                      value={query}
                      onChange={event => {
                        setPage(0)
                        setQuery(event.target.value)
                      }}
                      placeholder="Search agents..."
                      aria-label="Search handoff agents"
                      className="pl-9"
                    />
                  </div>
                  <Select
                    value={modeFilter}
                    onValueChange={value => {
                      setPage(0)
                      setModeFilter(value as HandoffAgentModeFilter)
                    }}
                  >
                    <SelectTrigger aria-label="Filter handoff agents by mode">
                      <SelectValue placeholder="All modes" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All modes</SelectItem>
                      <SelectItem value="provider">Providers</SelectItem>
                      <SelectItem value="collector">Collectors</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center justify-between text-sm">
                  <span aria-live="polite">
                    {loading ? 'Searching…' : total + ' matches'}
                  </span>
                  <button
                    type="button"
                    aria-pressed={onlySelected}
                    className="underline underline-offset-4"
                    onClick={() => {
                      setOnlySelected(!onlySelected)
                      setPage(0)
                      setQuery('')
                      setModeFilter('all')
                    }}
                  >
                    {onlySelected
                      ? 'Show all'
                      : 'Selected (' + draft.length + ')'}
                  </button>
                </div>
                {loading ? (
                  <p role="status" className="py-6 text-center text-sm">
                    Loading agents…
                  </p>
                ) : total === 0 ? (
                  <p className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
                    No agents match your search and filter.
                  </p>
                ) : (
                  <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                    {agents.map(a => (
                      <label
                        key={a.id}
                        className="flex cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2.5 transition-colors hover:bg-bg-hover"
                      >
                        <input
                          type="checkbox"
                          checked={selected.has(a.id)}
                          onChange={() => toggleTarget(a.id)}
                          disabled={disabled}
                          className="size-4 rounded border-border"
                        />
                        <div className="flex flex-1 items-center gap-2">
                          <span className="text-sm font-medium break-all">
                            {a.name}
                          </span>
                          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] tracking-wider text-muted-foreground uppercase">
                            {a.mode}
                          </span>
                        </div>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="flex items-center justify-end gap-2">
              {total > PAGE_SIZE && (
                <div className="mr-auto flex items-center gap-1">
                  <Button
                    size="sm"
                    type="button"
                    variant="outline"
                    aria-label="Previous agents"
                    disabled={!current}
                    onClick={() => setPage(current - 1)}
                  >
                    ←
                  </Button>
                  <span className="text-xs">
                    {current + 1}/{Math.ceil(total / PAGE_SIZE)}
                  </span>
                  <Button
                    size="sm"
                    type="button"
                    variant="outline"
                    aria-label="Next agents"
                    disabled={(current + 1) * PAGE_SIZE >= total}
                    onClick={() => setPage(current + 1)}
                  >
                    →
                  </Button>
                </div>
              )}
              <Button
                size="sm"
                type="button"
                disabled={disabled || loading || failed}
                onClick={() => {
                  onChange(draft)
                  setOpen(false)
                }}
              >
                Apply ({draft.length})
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  )
}
