'use client'

import { useState, useRef } from 'react'
import {
  CalendarDays,
  CheckCircle2,
  Clock3,
  Loader2,
  CalendarCheck2
} from 'lucide-react'
import type { PublicAgent } from '@vibesboard/contracts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog'

type Visit = {
  id: string
  start: string
  end: string
  name: string
  email: string
  meet?: string
}
type Step =
  'times' | 'review' | 'list' | 'cancel' | 'booked' | 'moved' | 'cancelled'
type Props = {
  agentId: string
  config: NonNullable<PublicAgent['appointments']>
  embed?: boolean
  requestHeaders?: Record<string, string>
  onVisitorToken?: (token: string) => void
  disabled: boolean
}

export function AppointmentPicker({
  agentId,
  config,
  embed,
  disabled,
  requestHeaders,
  onVisitorToken
}: Props) {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<Step>('times')
  const [date, setDate] = useState('')
  const [slots, setSlots] = useState<string[]>([])
  const [selected, setSelected] = useState('')
  const [visits, setVisits] = useState<Visit[]>([])
  const [current, setCurrent] = useState<Visit>()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const seq = useRef(0)
  const timezone = config.timezone
  const dayKey = (d: Date) =>
    new Intl.DateTimeFormat('sv-SE', { timeZone: timezone }).format(d)
  const today = dayKey(new Date())
  const display = (iso: string, opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-US', { timeZone: timezone, ...opts }).format(
      new Date(iso)
    )
  const time = (iso: string) =>
    display(iso, { hour: 'numeric', minute: '2-digit' })
  const when = (iso: string) =>
    display(iso, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }) +
    ' · ' +
    time(iso)
  const duration = current
    ? (Date.parse(current.end) - Date.parse(current.start)) / 60000
    : config.minutes
  const dates = (from: string) =>
    Array.from({ length: 42 }, (_, i) => {
      const d = new Date(from + 'T12:00:00Z')
      d.setUTCDate(d.getUTCDate() + i)
      return d
    })
      .filter(d => config.days.includes(d.getUTCDay()))
      .slice(0, 5)
  const days = dates(today)
  const first = days[0]?.toISOString().slice(0, 10) ?? today
  const titles: Record<Step, string> = {
    times: current ? 'Choose a new time' : 'Choose a time',
    review: current ? 'Review your change' : 'Review your appointment',
    list: 'My appointments',
    cancel: 'Cancel this appointment?',
    booked: 'Appointment confirmed',
    moved: 'Appointment rescheduled',
    cancelled: 'Appointment cancelled'
  }
  async function request(body: Record<string, unknown>) {
    const id = ++seq.current
    setError('')
    setBusy(true)
    try {
      const res = await fetch(
        '/api/public/agents/' + agentId + '/appointments',
        {
          method: 'POST',
          headers: { ...requestHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...body,
            embed,
            timezone,
            minutes: config.minutes
          })
        }
      )
      const data = await res.json()
      if (id !== seq.current) return
      const token = res.headers.get('x-visitor-token')
      if (token) onVisitorToken?.(token)
      if (!res.ok) {
        if (res.status === 409 && step === 'review') {
          setStep('times')
          setSlots(old => old.filter(x => x !== selected))
        }
        setError(data.error || 'Please try again.')
        return
      }
      return data
    } catch {
      if (id === seq.current)
        setError(
          'Could not connect. Check My appointments before trying again.'
        )
    } finally {
      if (id === seq.current) setBusy(false)
    }
  }
  async function times(day: string, visit?: Visit, suggestNext = false) {
    setOpen(true)
    setStep('times')
    setCurrent(visit)
    setDate(day)
    setSlots([])
    const data = await request({ action: 'slots', date: day, id: visit?.id })
    // On first open, skip an exhausted day. Never change a date the visitor chose.
    if (data && !data.slots.length && suggestNext && days[1]) {
      await times(days[1].toISOString().slice(0, 10))
      return
    }
    if (data) setSlots(data.slots)
  }
  async function list() {
    setOpen(true)
    setCurrent(undefined)
    setStep('list')
    setVisits([])
    const data = await request({ action: 'list' })
    if (data) setVisits(data.appointments)
  }
  async function confirm() {
    if (saving || busy) return
    setSaving(true)
    const cancel = step === 'cancel'
    const data = await request(
      current
        ? {
            action: cancel ? 'cancel' : 'move',
            id: current.id,
            original: current.start,
            start: selected,
            date
          }
        : { action: 'book', date, start: selected, name, email }
    )
    setSaving(false)
    if (!data) return
    if (!cancel) setCurrent(data.appointment)
    setStep(cancel ? 'cancelled' : current ? 'moved' : 'booked')
  }
  function close() {
    if (saving) return
    seq.current++
    setOpen(false)
    setBusy(false)
    setError('')
  }
  const controls = (visit: Visit) => (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        variant="outline"
        onClick={() => times(dayKey(new Date(visit.start)), visit)}
      >
        Reschedule
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="text-red-600 dark:text-red-400"
        onClick={() => {
          setCurrent(visit)
          setError('')
          setStep('cancel')
        }}
      >
        Cancel appointment
      </Button>
    </div>
  )
  return (
    <>
      <div className="mx-auto flex w-full max-w-[760px] flex-wrap items-center gap-2 px-4 py-2">
        <Button
          size="sm"
          className="h-10 gap-1.5 rounded-full px-3 tracking-wide"
          disabled={disabled}
          onClick={() => times(first, undefined, true)}
        >
          <CalendarDays className="size-4" />
          Book a time
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-10 gap-1.5 rounded-full px-3 tracking-wide"
          disabled={disabled}
          onClick={list}
        >
          <CalendarCheck2 className="size-4" />
          My appointments
        </Button>
      </div>
      <Dialog
        open={open}
        onOpenChange={v => {
          if (!v) close()
        }}
      >
        <DialogContent className="max-h-[94dvh] w-[calc(100%-1rem)] gap-4 overflow-y-auto p-5 sm:p-6">
          <div className="space-y-1 pr-6">
            <DialogTitle className="flex items-center gap-2 text-xl">
              {['booked', 'moved', 'cancelled'].includes(step) && (
                <CheckCircle2 className="size-5 text-emerald-600" />
              )}
              {titles[step]}
            </DialogTitle>
            <DialogDescription className="flex items-center gap-1.5">
              <Clock3 className="size-3.5" />
              {step !== 'list' && duration + ' min · '}
              {timezone.replaceAll('_', ' ')}
            </DialogDescription>
          </div>
          {error && (
            <p
              role="alert"
              className="rounded-xl bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300"
            >
              {error}
            </p>
          )}
          {step === 'times' && (
            <>
              {current && (
                <p className="text-sm">
                  Currently booked for {when(current.start)}
                </p>
              )}
              <div className="grid grid-cols-5 gap-1.5">
                {days.map(d => {
                  const key = d.toISOString().slice(0, 10)
                  return (
                    <button
                      type="button"
                      key={key}
                      aria-pressed={key === date}
                      onClick={() => times(key, current)}
                      className="rounded-xl border py-2 text-xs transition hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                    >
                      {key === today
                        ? 'Today'
                        : d.toLocaleDateString('en-US', {
                            weekday: 'short',
                            timeZone: 'UTC'
                          })}
                      <span className="mt-1 block font-semibold">
                        {d.toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          timeZone: 'UTC'
                        })}
                      </span>
                    </button>
                  )
                })}
              </div>
              <label className="flex items-center justify-between gap-3 text-sm font-medium">
                Choose a date
                <Input
                  className="w-auto"
                  type="date"
                  min={today}
                  value={date}
                  onChange={e => {
                    if (e.target.value >= today)
                      void times(e.target.value, current)
                  }}
                />
              </label>
              {busy ? (
                <p
                  role="status"
                  className="flex items-center gap-2 py-4 text-sm"
                >
                  <Loader2 className="size-4 animate-spin" />
                  Checking Google Calendar…
                </p>
              ) : slots.length ? (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {slots.map(s => (
                    <Button
                      key={s}
                      variant="outline"
                      className="h-11 rounded-xl px-1 font-sans text-sm font-medium tracking-normal tabular-nums hover:border-primary"
                      onClick={() => {
                        setSelected(s)
                        setError('')
                        setStep('review')
                      }}
                    >
                      {time(s)}
                    </Button>
                  ))}
                </div>
              ) : (
                !error && (
                  <p className="rounded-xl bg-muted p-4 text-sm">
                    No openings on this date. Try another day.
                  </p>
                )
              )}
              {!busy && (
                <Button variant="ghost" onClick={() => times(date, current)}>
                  Refresh times
                </Button>
              )}
            </>
          )}
          {step === 'review' && (
            <form
              className="grid gap-4"
              onSubmit={e => {
                e.preventDefault()
                void confirm()
              }}
            >
              <div className="space-y-1 rounded-xl bg-muted p-4 text-sm">
                {current && (
                  <p className="text-muted-foreground">
                    From {when(current.start)}
                  </p>
                )}
                <p className="font-semibold">
                  {current ? 'To ' : ''}
                  {when(selected)} –{' '}
                  {time(
                    new Date(
                      Date.parse(selected) + duration * 60000
                    ).toISOString()
                  )}
                </p>
                {current && <p className="break-all">{current.email}</p>}
              </div>
              {!current && (
                <>
                  <label className="grid gap-1.5 text-sm font-medium">
                    Full name
                    <Input
                      required
                      autoComplete="name"
                      maxLength={100}
                      value={name}
                      onChange={e => setName(e.target.value)}
                    />
                  </label>
                  <label className="grid gap-1.5 text-sm font-medium">
                    Email for your invitation
                    <Input
                      required
                      type="email"
                      autoComplete="email"
                      maxLength={254}
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                    />
                  </label>
                </>
              )}
              <div className="flex flex-wrap justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => times(date, current)}
                >
                  Change time
                </Button>
                <Button
                  type="submit"
                  disabled={
                    saving || (!current && (!name.trim() || !email.trim()))
                  }
                >
                  {saving
                    ? 'Saving…'
                    : current
                      ? 'Confirm new time'
                      : 'Confirm booking'}
                </Button>
              </div>
            </form>
          )}
          {step === 'list' && (
            <>
              <p className="text-sm text-muted-foreground">
                Upcoming appointments booked in this browser.
              </p>
              {busy ? (
                <p role="status">Loading…</p>
              ) : (
                visits.map(v => (
                  <div key={v.id} className="grid gap-2 rounded-xl border p-4">
                    <p className="font-semibold">
                      {when(v.start)} – {time(v.end)}
                    </p>
                    <p className="text-sm break-all">
                      {v.name} · {v.email}
                    </p>
                    {v.meet && (
                      <a
                        href={v.meet}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm underline"
                      >
                        Join Google Meet
                      </a>
                    )}
                    {controls(v)}
                  </div>
                ))
              )}
              {!busy && !error && !visits.length && (
                <p>No upcoming appointments.</p>
              )}
              <Button onClick={() => times(first, undefined, true)}>
                Book a time
              </Button>
            </>
          )}
          {step === 'cancel' && current && (
            <>
              <p>
                {when(current.start)} – {time(current.end)}
              </p>
              <p className="text-sm break-all">
                This will remove the event and notify {current.email}.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" disabled={saving} onClick={list}>
                  Keep appointment
                </Button>
                <Button
                  disabled={saving}
                  className="bg-red-700 text-white hover:bg-red-800"
                  onClick={confirm}
                >
                  {saving ? 'Cancelling…' : 'Confirm cancellation'}
                </Button>
              </div>
            </>
          )}
          {current && ['booked', 'moved', 'cancelled'].includes(step) && (
            <>
              <div className="grid gap-2 rounded-xl bg-muted p-4">
                <p className="font-semibold">
                  {when(current.start)} – {time(current.end)}
                </p>
                <p className="text-sm break-all">
                  {current.name} · {current.email}
                </p>
                {step !== 'cancelled' && current.meet && (
                  <a
                    href={current.meet}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm underline"
                  >
                    Join Google Meet
                  </a>
                )}
              </div>
              {step !== 'cancelled' && controls(current)}
              <Button onClick={close}>Done</Button>
            </>
          )}
          {error && step !== 'list' && (
            <Button variant="outline" onClick={list}>
              My appointments
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
