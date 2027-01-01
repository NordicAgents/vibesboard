'use client'

import { useState } from 'react'
import type {
  AgentBookingConfig,
  AgentCalendarAvailabilityConfig,
  AgentDataConfig,
  AgentSchedulingConfig
} from '@vibesboard/contracts'
import type { CollectionField } from '@vibesboard/contracts'
import type { ActionCapability } from '@vibesboard/agents/action-config'
import {
  CalendarDays,
  BedDouble,
  CalendarSearch,
  RefreshCw,
  ChevronRight,
  ChevronLeft
} from 'lucide-react'
import { AgentCalendarAvailabilitySettings } from './agent-calendar-availability-settings'
import { AgentSchedulingSettings } from './agent-scheduling-settings'
import { AgentBookingResourceConfig } from './agent-booking-resource-config'
import { AgentDataSettings } from './agent-data-settings'

interface Props {
  schedulingConfig: AgentSchedulingConfig | undefined
  onSchedulingConfigChange: (config: AgentSchedulingConfig) => void
  dataConfig: AgentDataConfig | undefined
  onDataConfigChange: (config: AgentDataConfig) => void
  calendarAvailabilityConfig: AgentCalendarAvailabilityConfig | undefined
  onCalendarAvailabilityConfigChange: (
    config: AgentCalendarAvailabilityConfig
  ) => void
  bookingConfig: AgentBookingConfig | undefined
  onBookingConfigChange: (config: AgentBookingConfig) => void
  disabled: boolean
  tenantId: string
  collectionFields: CollectionField[]
  initialCapability?: ActionCapability
  hasChanges?: boolean
  testUrl?: string
  allowAnonymous: boolean
  onGoToSetup?: () => void
}

const modes = [
  {
    key: 'scheduling',
    name: 'Appointments',
    description: 'Meetings and services',
    icon: CalendarDays
  },
  {
    key: 'booking',
    name: 'Stays',
    description: 'Rooms and properties',
    icon: BedDouble
  },
  {
    key: 'availability_only',
    name: 'Availability only',
    description: 'Check dates without booking',
    icon: CalendarSearch
  }
] as const

export function AgentActionsFlow({
  schedulingConfig,
  onSchedulingConfigChange,
  dataConfig,
  onDataConfigChange,
  calendarAvailabilityConfig,
  onCalendarAvailabilityConfigChange,
  bookingConfig,
  onBookingConfigChange,
  disabled,
  tenantId,
  collectionFields,
  initialCapability,

  hasChanges,
  testUrl,
  allowAnonymous,
  onGoToSetup
}: Props) {
  const enabled = {
    scheduling: schedulingConfig?.enabled,
    booking: bookingConfig?.enabled,
    availability_only: calendarAvailabilityConfig?.enabled
  }
  const active = modes.filter(m => enabled[m.key])
  const [panel, setPanel] = useState<ActionCapability | null>(
    initialCapability ?? null
  )
  const preferred =
    active[0]?.key ??
    (bookingConfig?.resources?.length ? 'booking' : 'scheduling')
  function switchMode(next: ActionCapability) {
    if (next !== 'scheduling' && schedulingConfig?.enabled)
      onSchedulingConfigChange({ ...schedulingConfig, enabled: false })
    if (next !== 'booking' && bookingConfig?.enabled)
      onBookingConfigChange({ ...bookingConfig, enabled: false })
    if (next !== 'availability_only' && calendarAvailabilityConfig?.enabled)
      onCalendarAvailabilityConfigChange({
        ...calendarAvailabilityConfig,
        enabled: false
      })
  }
  const actions = [
    {
      title: 'Bookings',
      icon: CalendarDays,
      detail: active.length
        ? active.map(m => m.name).join(' · ')
        : 'Schedule appointments, reserve rooms or check dates',
      configured: active.length > 0,
      target: preferred
    },
    {
      title: 'Data sync',
      icon: RefreshCw,
      detail: 'Send collected answers to a connected service',
      configured: dataConfig?.enabled,
      target: 'data' as const
    }
  ]
  if (!panel)
    return (
      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {actions.map(({ title, icon: Icon, detail, configured, target }) => (
          <button
            type="button"
            key={title}
            onClick={() => setPanel(target)}
            className="flex w-full items-center gap-3 p-4 text-left font-switzer hover:bg-muted/50 sm:gap-4 sm:p-5"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted">
              <Icon className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{title}</span>
              <span className="block text-sm text-muted-foreground">
                {detail}
              </span>
            </span>
            <span className="hidden text-sm font-medium sm:block">
              {configured ? 'Manage' : 'Set up'}
            </span>
            <ChevronRight className="size-4 shrink-0" />
          </button>
        ))}
      </div>
    )
  const booking = panel !== 'data'
  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-6">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setPanel(null)}
          className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4" />
          All actions
        </button>
        {booking && !hasChanges && enabled[panel] && testUrl && (
          <a
            href={testUrl}
            target="_blank"
            rel="noreferrer"
            className="rounded-full border border-border px-4 py-2 text-sm hover:bg-muted"
          >
            Test in chat ↗
          </a>
        )}
      </div>
      {booking && (
        <>
          <h2 className="text-xl font-semibold tracking-tight">
            What can visitors do?
          </h2>
          <div className="grid gap-2 sm:grid-cols-3">
            {modes.map(({ name, key, description, icon: Icon }) => (
              <button
                type="button"
                key={key}
                aria-pressed={key === panel}
                onClick={() => setPanel(key)}
                className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left font-switzer hover:bg-muted aria-pressed:border-[#79a04c] aria-pressed:bg-[#93c95c]/10 sm:flex-col sm:items-start"
              >
                <Icon className="size-5 shrink-0" />
                <span>
                  <span className="block text-sm font-semibold">{name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {description}
                  </span>
                </span>
              </button>
            ))}
          </div>
          {active.some(m => m.key !== panel) && (
            <p className="text-sm text-muted-foreground">
              {active.map(m => m.name).join(' and ')} currently enabled. Turning
              on another option replaces the current mode when you save. Your
              settings are kept.
            </p>
          )}
        </>
      )}
      {panel === 'scheduling' && (
        <AgentSchedulingSettings
          config={schedulingConfig}
          onChange={c => {
            if (c.enabled && !schedulingConfig?.enabled) switchMode(panel)
            onSchedulingConfigChange(c)
          }}
          disabled={disabled}
          tenantId={tenantId}
        />
      )}
      {panel === 'booking' && (
        <AgentBookingResourceConfig
          config={bookingConfig}
          onChange={c => {
            if (c.enabled && !bookingConfig?.enabled) switchMode(panel)
            onBookingConfigChange(c)
          }}
          disabled={disabled}
          tenantId={tenantId}
          allowAnonymous={allowAnonymous}
          onGoToSetup={onGoToSetup}
        />
      )}
      {panel === 'availability_only' && (
        <AgentCalendarAvailabilitySettings
          config={calendarAvailabilityConfig}
          onChange={c => {
            if (c.enabled && !calendarAvailabilityConfig?.enabled)
              switchMode(panel)
            onCalendarAvailabilityConfigChange(c)
          }}
          disabled={disabled}
          tenantId={tenantId}
        />
      )}
      {panel === 'data' && (
        <AgentDataSettings
          config={dataConfig}
          onChange={onDataConfigChange}
          disabled={disabled}
          tenantId={tenantId}
          collectionFields={collectionFields}
        />
      )}
    </div>
  )
}
