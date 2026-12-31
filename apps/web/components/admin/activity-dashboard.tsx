'use client'

import * as React from 'react'
import type {
  ActivityRow,
  ActivitySummary,
  UserActivityRow
} from '@vibesboard/tenants'

import { PageHeader } from '@/components/ui/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'

const ACTION_LABELS: Record<string, string> = {
  'user.signed_up': 'Signed up',
  'user.signed_in': 'Signed in',
  'page.viewed': 'Opened a screen',
  'agent.created': 'Created an agent',
  'agent.updated': 'Edited an agent',
  'agent.deleted': 'Deleted an agent',
  'channel.connected': 'Connected a channel',
  'invitation.sent': 'Invited a teammate',
  'invitation.accepted': 'Joined a team',
  'branding.updated': 'Changed branding',
  'feature.enabled': 'Switched a feature on',
  'feature.disabled': 'Switched a feature off',
  'workspace.created': 'Created a workspace'
}

const label = (action: string) => ACTION_LABELS[action] ?? action
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString() : 'Never'

/** Loads an admin report and remembers whether it failed. */
function useReport<T>(query: string) {
  const [state, setState] = React.useState<{
    query: string
    data?: T
    failed?: boolean
  }>({ query })
  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    const controller = new AbortController()
    fetch(`/api/admin/activity?${query}`, { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        setState({ query, data: await res.json() })
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ query, failed: true })
      })
    return () => controller.abort()
  }, [query, attempt])

  const current = state.query === query ? state : { query }
  return {
    data: current.data,
    failed: current.failed,
    retry: () => {
      setState({ query })
      setAttempt(n => n + 1)
    }
  }
}

function Loading({ failed, retry }: { failed?: boolean; retry: () => void }) {
  if (!failed) return <Skeleton className="h-40 w-full" />
  return (
    <div className="rounded-lg border p-6 text-sm">
      <p className="mb-3">Couldn&apos;t load this report.</p>
      <Button variant="outline" size="sm" onClick={retry}>
        Try again
      </Button>
    </div>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>
  )
}

function Pager({
  page,
  total,
  size,
  onPage
}: {
  page: number
  total: number
  size: number
  onPage: (page: number) => void
}) {
  const pages = Math.max(1, Math.ceil(total / size))
  return (
    <div className="flex items-center justify-between pt-3 text-sm text-muted-foreground">
      <span>
        Page {page} of {pages} · {total} in total
      </span>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  )
}

function Overview() {
  const { data, failed, retry } = useReport<ActivitySummary>('view=summary')
  if (!data) return <Loading failed={failed} retry={retry} />

  const { activeUsers, funnel, actions, pages } = data
  const steps = [
    ['Signed up', funnel.signedUp],
    ['Created an agent', funnel.createdAgent],
    ['Tested it', funnel.tested],
    ['Got a visitor', funnel.reachedVisitor]
  ] as const

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          ['Active today', activeUsers.day],
          ['Active in 7 days', activeUsers.week],
          ['Active in 30 days', activeUsers.month]
        ].map(([title, value]) => (
          <Card key={title}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">
                {title}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-3xl font-semibold tabular-nums">
              {value}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            How far new people got (signed up in the last 30 days)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {steps.map(([title, value]) => (
            <div key={title}>
              <div className="mb-1 flex justify-between text-sm">
                <span>{title}</span>
                <span className="tabular-nums text-muted-foreground">
                  {value}
                  {funnel.signedUp > 0 &&
                    ` · ${Math.round((value / funnel.signedUp) * 100)}%`}
                </span>
              </div>
              <div className="h-2 rounded-full bg-muted">
                <div
                  className="h-2 rounded-full bg-accent-orange"
                  style={{
                    width: `${funnel.signedUp ? (value / funnel.signedUp) * 100 : 0}%`
                  }}
                />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              What people did (30 days)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {actions.length === 0 ? (
              <Empty>Nothing yet.</Empty>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Action</TableHead>
                    <TableHead className="text-right">Times</TableHead>
                    <TableHead className="text-right">People</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {actions.map(row => (
                    <TableRow key={row.action}>
                      <TableCell>{label(row.action)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.count}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.users}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Most used screens (30 days)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {pages.length === 0 ? (
              <Empty>Nothing yet.</Empty>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Screen</TableHead>
                    <TableHead className="text-right">Views</TableHead>
                    <TableHead className="text-right">People</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pages.map(row => (
                    <TableRow key={row.path}>
                      <TableCell className="break-all font-mono text-xs">
                        {row.path}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.views}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.users}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

type Person = { id: string; email: string }

function People({ onSelect }: { onSelect: (person: Person) => void }) {
  const [search, setSearch] = React.useState('')
  const [page, setPage] = React.useState(1)
  const params = new URLSearchParams({ view: 'people', page: String(page) })
  if (search) params.set('search', search)
  const { data, failed, retry } = useReport<{
    users: UserActivityRow[]
    total: number
  }>(params.toString())

  return (
    <div className="space-y-3">
      <Input
        aria-label="Search by email"
        placeholder="Search by email"
        className="max-w-sm"
        value={search}
        onChange={e => {
          setSearch(e.target.value)
          setPage(1)
        }}
      />
      {!data ? (
        <Loading failed={failed} retry={retry} />
      ) : data.users.length === 0 ? (
        <Empty>No one matches.</Empty>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead>Signed up</TableHead>
                <TableHead>Last seen</TableHead>
                <TableHead className="text-right">Agents</TableHead>
                <TableHead className="text-right">Actions, 30 days</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.users.map(user => (
                <TableRow key={user.id}>
                  <TableCell>
                    <button
                      type="button"
                      className="text-left underline-offset-4 hover:underline"
                      onClick={() => onSelect(user)}
                    >
                      {user.email}
                    </button>
                  </TableCell>
                  <TableCell>{when(user.signedUp)}</TableCell>
                  <TableCell>{when(user.lastSeen)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {user.agents}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {user.actions30d}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pager page={page} total={data.total} size={25} onPage={setPage} />
        </>
      )}
    </div>
  )
}

function Events({
  person,
  onClearPerson
}: {
  person: Person | null
  onClearPerson: () => void
}) {
  const [action, setAction] = React.useState('')
  const [page, setPage] = React.useState(1)
  const params = new URLSearchParams({ view: 'events', page: String(page) })
  if (action) params.set('action', action)
  if (person) params.set('userId', person.id)
  const { data, failed, retry } = useReport<{
    events: ActivityRow[]
    total: number
  }>(params.toString())

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Filter by action"
          className="h-9 rounded-md border bg-background px-3 text-sm"
          value={action}
          onChange={e => {
            setAction(e.target.value)
            setPage(1)
          }}
        >
          <option value="">All actions</option>
          {Object.entries(ACTION_LABELS).map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
        {person && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onClearPerson()
              setPage(1)
            }}
          >
            {person.email} ✕
          </Button>
        )}
      </div>
      {!data ? (
        <Loading failed={failed} retry={retry} />
      ) : data.events.length === 0 ? (
        <Empty>Nothing recorded yet.</Empty>
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Person</TableHead>
                <TableHead>What</TableHead>
                <TableHead>Detail</TableHead>
                <TableHead>Workspace</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.events.map(event => (
                <TableRow key={event.id}>
                  <TableCell className="whitespace-nowrap">
                    {when(event.createdAt)}
                  </TableCell>
                  <TableCell>{event.email}</TableCell>
                  <TableCell>{label(event.action)}</TableCell>
                  <TableCell className="break-all font-mono text-xs">
                    {event.detail}
                  </TableCell>
                  <TableCell>{event.workspace}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Pager page={page} total={data.total} size={50} onPage={setPage} />
        </>
      )}
    </div>
  )
}

export function ActivityDashboard() {
  const [tab, setTab] = React.useState('overview')
  const [person, setPerson] = React.useState<Person | null>(null)

  return (
    <div>
      <PageHeader
        title="Activity"
        description="Who uses the platform and what they do. Actions and screen names only, never what people type."
      />
      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="people">People</TabsTrigger>
          <TabsTrigger value="events">History</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <Overview />
        </TabsContent>
        <TabsContent value="people">
          <People
            onSelect={selected => {
              setPerson(selected)
              setTab('events')
            }}
          />
        </TabsContent>
        <TabsContent value="events">
          <Events person={person} onClearPerson={() => setPerson(null)} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
