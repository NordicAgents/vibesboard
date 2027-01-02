'use client'

import { useConfirmation } from '@/components/ui/confirmation'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import type { AgentSchedulingConfig } from '@vibesboard/contracts'
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import { CalendarDays, Plus, Trash2 } from 'lucide-react'
import { buildGoogleCalendarAuthPath } from '@vibesboard/scheduling/oauth-return'

interface CalendarConnectionSummary {
  id: string
  provider: string
  name: string
  email?: string
  status: string
}

const DEFAULT_CONFIG: AgentSchedulingConfig = {
  enabled: false,
  calendarConnectionId: null,
  defaultDurationMinutes: 30,
  bufferMinutes: 0,
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  availableHours: { start: '09:00', end: '17:00' },
  availableDays: [1, 2, 3, 4, 5],
  meetingTitleTemplate: 'Meeting with {{name}}',
  createMeetLink: true
}

const DAY_LABELS = [
  { value: 0, label: 'Sun' },
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' }
]

const DURATION_OPTIONS = [15, 30, 45, 60, 90, 120]
const BUFFER_OPTIONS = [0, 5, 10, 15, 30]

interface Props {
  config: AgentSchedulingConfig | undefined
  onChange: (config: AgentSchedulingConfig) => void
  disabled: boolean
  tenantId: string
  section?: 'all' | 'source' | 'behavior'
}

export function AgentSchedulingSettings({
  config,
  onChange,
  disabled,
  tenantId,
  section = 'all'
}: Props) {
  const askConfirmation = useConfirmation()
  const saved = config ?? DEFAULT_CONFIG
  const search = useSearchParams()
  const [problem, setProblem] = useState('')
  const [connections, setConnections] = useState<CalendarConnectionSummary[]>(
    []
  )
  const [loadingConnections, setLoadingConnections] = useState(true)
  const activeConnections = connections.filter(c => c.status === 'active')
  const current =
    !saved.calendarConnectionId && activeConnections.length === 1
      ? { ...saved, calendarConnectionId: activeConnections[0].id }
      : saved
  const invalidHours =
    !current.availableHours.start ||
    !current.availableHours.end ||
    current.availableHours.start >= current.availableHours.end ||
    !current.availableDays.length
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const res = await fetch('/api/scheduling/connections', {
          signal: controller.signal
        })
        if (!res.ok) throw new Error()
        const data = await res.json()
        const conns: CalendarConnectionSummary[] = data.connections ?? []
        setConnections(conns)
      } catch {
        if (!controller.signal.aborted)
          setProblem('Could not load calendars. Refresh the page to retry.')
      } finally {
        setLoadingConnections(false)
      }
    }
    load()
    return () => controller.abort()
  }, [tenantId])

  const update = (patch: Partial<AgentSchedulingConfig>) => {
    onChange({ ...current, ...patch })
  }

  const toggleDay = (day: number) => {
    const days = current.availableDays.includes(day)
      ? current.availableDays.filter(d => d !== day)
      : [...current.availableDays, day].sort((a, b) => a - b)
    update({ availableDays: days })
  }

  const handleConnect = () => {
    const query = new URLSearchParams(window.location.search)
    query.set('tab', 'actions')
    query.set('capability', 'scheduling')
    query.delete('scheduling_error')
    query.delete('scheduling_connected')
    const returnTo = window.location.pathname + '?' + query
    window.location.href = buildGoogleCalendarAuthPath(returnTo)
  }

  const handleDisconnect = async (connectionId: string) => {
    try {
      if (
        !(await askConfirmation({
          title: `Disconnect calendar?`,
          description: `${connections.find(c => c.id === connectionId)?.name ?? 'This calendar'} will be disconnected for the whole workspace. Other agents may lose access.`,
          action: 'Disconnect'
        }))
      )
        return
      const response = await fetch(
        `/api/scheduling/connections/${connectionId}`,
        {
          method: 'DELETE'
        }
      )
      if (!response.ok) throw new Error()
      setConnections(prev => prev.filter(c => c.id !== connectionId))
      if (current.calendarConnectionId === connectionId) {
        update({ calendarConnectionId: null, enabled: false })
      }
    } catch {
      setProblem('Could not disconnect the calendar. Try again.')
    }
  }

  const selectedActive = activeConnections.some(
    c => c.id === current.calendarConnectionId
  )
  const showSource = section !== 'behavior'
  const showBehavior = section !== 'source'

  return (
    <div className="space-y-5 pb-8">
      {search.has('scheduling_error') && (
        <p role="alert" className="text-sm text-red-600">
          Google Calendar did not connect. Try again and allow calendar access.
        </p>
      )}
      {search.get('scheduling_connected') === 'true' &&
        activeConnections.length > 0 &&
        !current.enabled && (
          <p role="status" className="text-sm font-medium">
            Calendar connected. Accept appointments below to start taking
            appointments.
          </p>
        )}
      {problem && (
        <p role="alert" className="text-sm text-red-600">
          {problem}
        </p>
      )}
      {showSource && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              1. Connect Google Calendar
            </CardTitle>
            <CardDescription>
              Choose where new appointments should appear. Busy times are
              blocked automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {loadingConnections ? (
              <div className="flex h-16 items-center justify-center">
                <p className="text-xs text-muted-foreground">Loading...</p>
              </div>
            ) : (
              <>
                {connections.map(conn => (
                  <div
                    key={conn.id}
                    className="flex items-center justify-between rounded-lg border p-3"
                  >
                    <div className="flex items-center gap-3">
                      <CalendarDays className="size-4 text-muted-foreground" />
                      <div>
                        <p className="text-sm font-medium">{conn.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {conn.provider === 'google_calendar'
                            ? 'Google Calendar'
                            : conn.provider}{' '}
                          &middot; {conn.status}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {conn.status === 'active' && (
                        <input
                          aria-label={conn.name}
                          type="radio"
                          name="calendar-connection"
                          checked={current.calendarConnectionId === conn.id}
                          onChange={() =>
                            update({ calendarConnectionId: conn.id })
                          }
                          disabled={disabled}
                        />
                      )}
                      <button
                        aria-label={'Disconnect ' + conn.name}
                        onClick={() => handleDisconnect(conn.id)}
                        disabled={disabled}
                        className="rounded-md p-1 text-muted-foreground transition-colors hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ))}

                {!loadingConnections &&
                  current.calendarConnectionId &&
                  !selectedActive && (
                    <p role="alert" className="text-sm text-red-600">
                      Choose an active calendar or reconnect Google Calendar.
                    </p>
                  )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleConnect}
                  disabled={disabled}
                  className="w-full"
                >
                  <Plus className="mr-1.5 size-3.5" />
                  {activeConnections.length
                    ? 'Connect another calendar'
                    : 'Connect Google Calendar'}
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {showBehavior && (activeConnections.length > 0 || current.enabled) && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              2. Set your availability
            </CardTitle>
            <CardDescription>
              Start with 30-minute meetings on weekdays, or adjust the schedule
              below.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between rounded-md border p-3">
              <div>
                <p className="text-sm font-medium">Accept appointments</p>
                <p className="text-xs text-muted-foreground">
                  {!selectedActive
                    ? 'Scheduling needs a calendar connection before it can be enabled.'
                    : 'Agent can check appointment availability and book meetings.'}
                </p>
              </div>
              <Switch
                aria-label="Accept appointments"
                checked={current.enabled}
                disabled={disabled || (!selectedActive && !current.enabled)}
                onCheckedChange={enabled => update({ enabled })}
              />
            </div>

            {current.enabled && (
              <>
                {invalidHours && (
                  <p role="alert" className="text-sm text-red-600">
                    Choose at least one day and an end time after the start.
                  </p>
                )}
                {/* Default Duration */}
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Meeting length
                  </label>
                  <select
                    value={current.defaultDurationMinutes}
                    onChange={e =>
                      update({
                        defaultDurationMinutes: Number(e.target.value)
                      })
                    }
                    disabled={disabled}
                    className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                  >
                    {DURATION_OPTIONS.map(d => (
                      <option key={d} value={d}>
                        {d} minutes
                      </option>
                    ))}
                  </select>
                </div>

                {/* Timezone */}
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Timezone
                  </label>
                  <select
                    aria-label="Timezone"
                    className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                    value={current.timezone}
                    onChange={e => update({ timezone: e.target.value })}
                    disabled={disabled}
                  >
                    {Array.from(
                      new Set([
                        current.timezone,
                        'UTC',
                        ...Intl.supportedValuesOf('timeZone')
                      ])
                    ).map(zone => (
                      <option key={zone} value={zone}>
                        {zone.replaceAll('_', ' ')}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Available Hours */}
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Available Hours
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      type="time"
                      value={current.availableHours.start}
                      onChange={e =>
                        update({
                          availableHours: {
                            ...current.availableHours,
                            start: e.target.value
                          }
                        })
                      }
                      disabled={disabled}
                      className="w-32"
                    />
                    <span className="text-sm text-muted-foreground">to</span>
                    <Input
                      type="time"
                      value={current.availableHours.end}
                      onChange={e =>
                        update({
                          availableHours: {
                            ...current.availableHours,
                            end: e.target.value
                          }
                        })
                      }
                      disabled={disabled}
                      className="w-32"
                    />
                  </div>
                </div>

                {/* Available Days */}
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground">
                    Available Days
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {DAY_LABELS.map(({ value, label }) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={current.availableDays.includes(value)}
                        onClick={() => !disabled && toggleDay(value)}
                        disabled={disabled}
                        className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                          current.availableDays.includes(value)
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-background text-muted-foreground hover:bg-muted'
                        } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <details className="space-y-4 border-t border-border pt-3">
                  <summary className="cursor-pointer text-sm font-medium">
                    Advanced settings
                  </summary>
                  {/* Buffer Time */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Time between meetings
                    </label>
                    <select
                      value={current.bufferMinutes}
                      onChange={e =>
                        update({ bufferMinutes: Number(e.target.value) })
                      }
                      disabled={disabled}
                      className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                    >
                      {BUFFER_OPTIONS.map(b => (
                        <option key={b} value={b}>
                          {b === 0 ? 'No buffer' : `${b} minutes`}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Meeting Title Template */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-muted-foreground">
                      Meeting Title Template
                    </label>
                    <Input
                      value={current.meetingTitleTemplate}
                      onChange={e =>
                        update({ meetingTitleTemplate: e.target.value })
                      }
                      placeholder="Meeting with {{name}}"
                      disabled={disabled}
                    />
                    <p className="text-[10px] text-muted-foreground">
                      Use {'{{name}}'} for the attendee&apos;s name
                    </p>
                  </div>

                  {/* Google Meet Link Toggle */}
                  <div className="flex items-center justify-between rounded-md border p-3">
                    <div>
                      <p className="text-sm font-medium">
                        Create Google Meet link
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Auto-generate a video meeting link for each booking
                      </p>
                    </div>
                    <Switch
                      aria-label="Create Google Meet link"
                      checked={current.createMeetLink}
                      disabled={disabled}
                      onCheckedChange={createMeetLink =>
                        update({ createMeetLink })
                      }
                    />
                  </div>
                </details>
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
