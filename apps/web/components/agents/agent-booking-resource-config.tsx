'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'react-hot-toast'
import { nanoid } from 'nanoid'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription
} from '@/components/ui/card'
import { AlertTriangle, CalendarDays, Trash2, Plus } from 'lucide-react'
import type {
  AgentBookingConfig,
  BookableResource
} from '@vibesboard/contracts'
import { getBookingResourceConnectionPrompt } from '@vibesboard/agents/booking-resource-setup'
import { getDirectBookingAccessWarning } from '@vibesboard/agents/direct-booking-access-warning'
import { buildGoogleCalendarAuthPath } from '@vibesboard/scheduling/oauth-return'

interface CalendarConnectionSummary {
  id: string
  name: string
  status: string
}

interface GoogleCalendarItem {
  id: string
  summary: string
  primary: boolean
  timeZone?: string
}

interface Props {
  config: AgentBookingConfig | undefined
  onChange: (config: AgentBookingConfig) => void
  disabled: boolean
  tenantId: string
  section?: 'all' | 'resources' | 'behavior'
  allowAnonymous: boolean
  onGoToSetup?: () => void
}

const DEFAULT_CONFIG: AgentBookingConfig = {
  enabled: false,
  resources: [],
  mode: 'enquiry',
  eventTitleTemplate: '{guest_name} ({guest_count} guests)',
  eventTimeMode: 'all-day',
  overlapProtection: true
}

interface DraftResource {
  name: string
  calendarConnectionId: string
  calendarId: string
  calendarName: string
  timezone: string
}

const EMPTY_DRAFT: DraftResource = {
  name: '',
  calendarConnectionId: '',
  calendarId: '',
  calendarName: '',
  timezone: ''
}

const IANA_TIMEZONES: string[] =
  typeof Intl !== 'undefined' && 'supportedValuesOf' in Intl
    ? (Intl as any).supportedValuesOf('timeZone')
    : [
        'UTC',
        'America/New_York',
        'America/Los_Angeles',
        'Europe/London',
        'Europe/Paris',
        'Asia/Kolkata',
        'Asia/Tokyo',
        'Australia/Sydney'
      ]

export function AgentBookingResourceConfig({
  config,
  onChange,
  disabled,
  tenantId,
  section = 'all',
  allowAnonymous,
  onGoToSetup
}: Props) {
  const current = config ?? DEFAULT_CONFIG

  const [connections, setConnections] = useState<CalendarConnectionSummary[]>(
    []
  )
  const [loadingConnections, setLoadingConnections] = useState(true)

  const [adding, setAdding] = useState(!current.resources.length)
  const [draft, setDraft] = useState<DraftResource>(EMPTY_DRAFT)
  const [calendars, setCalendars] = useState<GoogleCalendarItem[]>([])
  const [loadingCalendars, setLoadingCalendars] = useState(false)

  const loadConnections = useCallback(
    async (signal?: AbortSignal) => {
      if (!tenantId) {
        setConnections([])
        setLoadingConnections(false)
        return
      }

      setLoadingConnections(true)
      try {
        const res = await fetch('/api/scheduling/connections', { signal })
        if (!res.ok) {
          toast.error('Failed to load calendar connections')
          return
        }
        const data = await res.json()
        setConnections(data.connections ?? [])
      } catch (err) {
        if (!(err instanceof Error && err.name === 'AbortError')) {
          toast.error('Failed to load calendar connections')
        }
      } finally {
        if (!signal?.aborted) setLoadingConnections(false)
      }
    },
    [tenantId]
  )

  // Load calendar connections on mount and when the tenant changes.
  useEffect(() => {
    const controller = new AbortController()
    void loadConnections(controller.signal)
    return () => controller.abort()
  }, [loadConnections])

  // If the owner completes OAuth in another tab/window and returns here,
  // refresh so the new connection appears without a manual reload.
  useEffect(() => {
    const handleFocus = () => {
      void loadConnections()
    }
    window.addEventListener('focus', handleFocus)
    return () => window.removeEventListener('focus', handleFocus)
  }, [loadConnections])

  // Load calendars when draft connection changes
  useEffect(() => {
    if (!draft.calendarConnectionId) {
      setCalendars([])
      return
    }
    let mounted = true
    setLoadingCalendars(true)
    fetch(`/api/scheduling/connections/${draft.calendarConnectionId}/calendars`)
      .then(r => r.json())
      .then(data => {
        if (!mounted) return
        const items: GoogleCalendarItem[] = data.calendars ?? []
        setCalendars(items)
        // Prefer the calendar timezone unless the owner already chose one.
        if (items.length > 0 && !draft.calendarId) {
          const first = items.find(c => c.primary) ?? items[0]
          setDraft(d => ({
            ...d,
            calendarId: first.id,
            calendarName: first.summary,
            timezone:
              d.timezone ||
              first.timeZone ||
              Intl.DateTimeFormat().resolvedOptions().timeZone ||
              'UTC'
          }))
        }
      })
      .catch(() =>
        toast.error('Could not load calendars — check your connection')
      )
      .finally(() => {
        if (mounted) setLoadingCalendars(false)
      })
    return () => {
      mounted = false
    }
  }, [draft.calendarConnectionId]) // eslint-disable-line react-hooks/exhaustive-deps

  const update = (patch: Partial<AgentBookingConfig>) =>
    onChange({ ...current, ...patch })

  const addResource = () => {
    if (
      !draft.name.trim() ||
      !draft.calendarConnectionId ||
      !draft.calendarId
    ) {
      toast.error(
        'Fill in resource name, connection, and calendar before adding.'
      )
      return
    }
    const tz = draft.timezone || 'UTC'
    const resource: BookableResource = {
      id: nanoid(),
      name: draft.name.trim(),
      calendarConnectionId: draft.calendarConnectionId,
      calendarId: draft.calendarId,
      calendarName: draft.calendarName,
      timezone: tz
    }
    update({ resources: [...current.resources, resource] })
    setDraft(EMPTY_DRAFT)
    setCalendars([])
    setAdding(false)
  }

  const removeResource = (id: string) => {
    const resources = current.resources.filter(r => r.id !== id)
    update({
      resources,
      enabled: resources.length > 0 ? current.enabled : false
    })
  }

  const activeConnections = connections.filter(c => c.status === 'active')
  useEffect(() => {
    if (
      adding &&
      activeConnections.length === 1 &&
      !draft.calendarConnectionId
    ) {
      setDraft(d => ({
        ...d,
        calendarConnectionId: activeConnections[0].id
      }))
    }
  }, [adding, connections, draft.calendarConnectionId])
  const connectionPrompt = getBookingResourceConnectionPrompt({
    loadingConnections,
    activeConnectionCount: activeConnections.length,
    totalConnectionCount: connections.length
  })
  const canEnable = current.resources.length > 0
  const showResources = section !== 'behavior'
  const showBehavior = section !== 'resources'
  const directBookingWarning = getDirectBookingAccessWarning(
    current,
    allowAnonymous
  )

  const handleConnectCalendar = () => {
    const query = new URLSearchParams(window.location.search)
    query.set('tab', 'actions')
    query.set('capability', 'booking')
    const returnTo = window.location.pathname + '?' + query
    window.location.href = buildGoogleCalendarAuthPath(returnTo)
  }

  return (
    <div className="space-y-5 pb-8">
      {showResources && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">1. Rooms and calendars</CardTitle>
            <CardDescription>
              Use a separate calendar for each room or property.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {current.resources.map(r => (
              <div
                key={r.id}
                className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"
              >
                <div>
                  <p className="font-medium">{r.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {r.calendarName} · {r.timezone}
                  </p>
                </div>
                <button
                  onClick={() => removeResource(r.id)}
                  disabled={disabled}
                  className="rounded-md p-1 text-muted-foreground transition-colors hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}

            {adding ? (
              <div className="space-y-3 rounded-lg border p-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Room or property name
                  </label>
                  <Input
                    placeholder="e.g. Glass Cabin"
                    value={draft.name}
                    onChange={e =>
                      setDraft(d => ({ ...d, name: e.target.value }))
                    }
                    disabled={disabled}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Calendar connection
                  </label>
                  {loadingConnections ? (
                    <p className="text-xs text-muted-foreground">Loading...</p>
                  ) : (
                    <div className="space-y-2">
                      <select
                        value={draft.calendarConnectionId}
                        onChange={e =>
                          setDraft(d => ({
                            ...d,
                            calendarConnectionId: e.target.value,
                            calendarId: '',
                            calendarName: ''
                          }))
                        }
                        disabled={disabled || activeConnections.length === 0}
                        className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                      >
                        <option value="">
                          {activeConnections.length > 0
                            ? 'Select a connection…'
                            : 'No active Google Calendar connections'}
                        </option>
                        {activeConnections.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>

                      {connectionPrompt.message && (
                        <p className="text-xs text-muted-foreground">
                          {connectionPrompt.message}
                        </p>
                      )}

                      <Button
                        type="button"
                        size="sm"
                        variant={
                          connectionPrompt.showConnectAction
                            ? 'default'
                            : 'outline'
                        }
                        onClick={handleConnectCalendar}
                        disabled={disabled}
                        className="w-full"
                      >
                        <CalendarDays className="mr-1.5 size-3.5" />
                        {activeConnections.length > 0
                          ? 'Connect another Google Calendar'
                          : 'Connect Google Calendar'}
                      </Button>
                    </div>
                  )}
                </div>

                {draft.calendarConnectionId && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Calendar
                    </label>
                    {loadingCalendars ? (
                      <p className="text-xs text-muted-foreground">
                        Loading calendars...
                      </p>
                    ) : (
                      <select
                        value={draft.calendarId}
                        onChange={e => {
                          const cal = calendars.find(
                            c => c.id === e.target.value
                          )
                          if (cal)
                            setDraft(d => ({
                              ...d,
                              calendarId: cal.id,
                              calendarName: cal.summary,
                              timezone: cal.timeZone || d.timezone
                            }))
                        }}
                        disabled={disabled}
                        className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                      >
                        <option value="">Select a calendar…</option>
                        {calendars.map(cal => (
                          <option key={cal.id} value={cal.id}>
                            {cal.summary}
                            {cal.primary ? ' (primary)' : ''}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Timezone
                  </label>
                  <select
                    aria-label="Property timezone"
                    value={
                      draft.timezone ||
                      Intl.DateTimeFormat().resolvedOptions().timeZone
                    }
                    onChange={e =>
                      setDraft(d => ({ ...d, timezone: e.target.value }))
                    }
                    disabled={disabled}
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    {IANA_TIMEZONES.map(tz => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground">
                    Use the local time at the property.
                  </p>
                </div>

                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={addResource}
                    disabled={
                      disabled ||
                      loadingCalendars ||
                      !draft.calendarId ||
                      !draft.name.trim()
                    }
                  >
                    Add room
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setAdding(false)
                      setDraft(EMPTY_DRAFT)
                      setCalendars([])
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setAdding(true)}
                disabled={disabled}
                className="w-full"
              >
                <Plus className="mr-1.5 size-3.5" />
                Add room
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {showBehavior && (
        <>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">2. Stay requests</CardTitle>
              <CardDescription>
                Choose how guests request a stay.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center justify-between rounded-md border p-3">
                <div>
                  <p className="text-sm font-medium">Enable stays</p>
                  <p className="text-xs text-muted-foreground">
                    {canEnable
                      ? 'Allow guests to check dates for your rooms.'
                      : 'Add a room first.'}
                  </p>
                </div>
                <Switch
                  aria-label="Enable stays"
                  checked={current.enabled}
                  disabled={disabled || !canEnable}
                  onCheckedChange={enabled => update({ enabled })}
                />
              </div>
            </CardContent>
          </Card>

          {current.enabled && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">3. Confirmation</CardTitle>
                <CardDescription>
                  Choose whether the agent handles guest enquiries or direct
                  owner booking management.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Mode
                  </label>
                  <select
                    aria-label="Confirmation"
                    value={current.mode ?? 'enquiry'}
                    onChange={e =>
                      update({ mode: e.target.value as 'enquiry' | 'direct' })
                    }
                    disabled={disabled}
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    <option value="enquiry">
                      Guest requests · review before confirming
                    </option>
                    <option value="direct">
                      Owner bookings · guests can only check dates
                    </option>
                  </select>
                </div>

                {directBookingWarning && (
                  <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                    <div className="flex gap-2">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                      <div className="space-y-2">
                        <div>
                          <p className="text-sm font-medium">
                            {directBookingWarning.title}
                          </p>
                          <p className="mt-1 text-xs leading-relaxed">
                            {directBookingWarning.message}
                          </p>
                        </div>
                        {onGoToSetup && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={onGoToSetup}
                            disabled={disabled}
                            className="border-amber-300 bg-white/70 text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100 dark:hover:bg-amber-900/30"
                          >
                            {directBookingWarning.actionLabel}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {current.mode === 'direct' && (
                  <details className="space-y-4">
                    <summary className="cursor-pointer text-sm font-medium">
                      Advanced settings
                    </summary>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-muted-foreground">
                        Event title template
                      </label>
                      <Input
                        placeholder="{guest_name} ({guest_count} guests)"
                        value={
                          current.eventTitleTemplate ??
                          '{guest_name} ({guest_count} guests)'
                        }
                        onChange={e =>
                          update({ eventTitleTemplate: e.target.value })
                        }
                        disabled={disabled}
                      />
                      <p className="text-xs text-muted-foreground">
                        Use {'{guest_name}'} and {'{guest_count}'} as
                        placeholders.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-muted-foreground">
                        Event time mode
                      </label>
                      <select
                        value={current.eventTimeMode ?? 'all-day'}
                        onChange={e =>
                          update({
                            eventTimeMode: e.target.value as 'all-day' | 'timed'
                          })
                        }
                        disabled={disabled}
                        className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                      >
                        <option value="all-day">
                          All-day events (date only)
                        </option>
                        <option value="timed">
                          Timed events (2pm check-in, 11am check-out)
                        </option>
                      </select>
                    </div>

                    <div className="flex items-center justify-between rounded-md border p-3">
                      <div>
                        <p className="text-sm font-medium">
                          Overlap protection
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Block bookings that overlap with existing events
                        </p>
                      </div>
                      <Switch
                        checked={current.overlapProtection !== false}
                        disabled={disabled}
                        onCheckedChange={overlapProtection =>
                          update({ overlapProtection })
                        }
                      />
                    </div>
                  </details>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
