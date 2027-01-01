// lib/agent/actions/appointments/tools.ts
import { type CalendarConnectionDocument } from '@vibesboard/contracts'
import {
  createProvider,
  type SchedulingProvider
} from '@vibesboard/scheduling/providers'
import {
  getCalendarConnection,
  getValidAccessToken
} from '@vibesboard/scheduling/connections'
import {
  withCalendarLock,
  hasAppointmentOverlap,
  upsertBooking,
  findActiveBookingByAttendee,
  setBookingStatus,
  listVisitorBookings
} from '@vibesboard/scheduling/bookings'
import { formatSlotDisplay, localDate, wallClockToInstant } from '../shared/calendar.ts'
import type { RegisteredTool } from '@vibesboard/ai/tools/base'
import type { VibeAgent } from '@vibesboard/contracts'
import type { ActionContext } from '../types.ts'
import type { AppointmentsConfig } from './types.ts'

interface AppointmentsToolContext extends Pick<
  ActionContext,
  'visitor' | 'appointmentId' | 'onAppointmentChange'
> {
  agent: VibeAgent
  connection: CalendarConnectionDocument
  config: AppointmentsConfig
}

const unavailable =
  'This time is unavailable. Check availability and offer another time.'

async function slotTaken(
  ctx: AppointmentsToolContext,
  db: Parameters<typeof hasAppointmentOverlap>[0],
  provider: SchedulingProvider,
  startTime: string,
  endTime: string,
  moving?: { id: string; externalEventId: string }
) {
  const buffer = Math.max(0, ctx.config.bufferMinutes ?? 0) * 60000
  const start = new Date(Date.parse(startTime) - buffer)
  const end = new Date(Date.parse(endTime) + buffer)
  if (!(start < end)) throw new Error('Invalid appointment time')
  return (
    (await hasAppointmentOverlap(
      db,
      ctx.agent.tenantId!,
      ctx.connection.id,
      start,
      end,
      moving?.id
    )) || (await provider.hasConflict(start, end, moving?.externalEventId))
  )
}

interface ParsedBookingArgs {
  startTime: string
  attendeeName: string
  attendeeEmail: string
  durationMinutes: number
  endTime: string
  title: string
  description?: string
}

/**
 * Validate + normalize the book_appointment tool args. Returns an error string
 * when the input is invalid, or the parsed booking fields otherwise. Extracted
 * to keep the tool's `execute` body under the CCN budget.
 */
/** Resolve the derived booking fields (duration, end time, title, description). */
function deriveBookingFields(
  args: Record<string, unknown>,
  ctx: AppointmentsToolContext,
  startTime: string,
  attendeeName: string
): {
  durationMinutes: number
  endTime: string
  title: string
  description?: string
} {
  const validDuration =
    typeof args.duration_minutes === 'number' && args.duration_minutes > 0
  const durationMinutes = validDuration
    ? (args.duration_minutes as number)
    : ctx.config.defaultDurationMinutes

  const endTime = new Date(
    new Date(startTime).getTime() + durationMinutes * 60 * 1000
  ).toISOString()

  const title = args.title
    ? String(args.title)
    : ctx.config.meetingTitleTemplate.replace('{{name}}', attendeeName)
  const description = args.description
    ? String(args.description)
    : (ctx.config.meetingDescription ?? undefined)

  return { durationMinutes, endTime, title, description }
}

function parseBookingArgs(
  args: Record<string, unknown>,
  ctx: AppointmentsToolContext
): string | ParsedBookingArgs {
  const requestedStart = String(args.start_time ?? '').trim()
  const attendeeName = String(args.attendee_name ?? '').trim()
  const attendeeEmail = String(args.attendee_email ?? '').trim()

  if (!requestedStart || !attendeeName || !attendeeEmail) {
    return 'Missing required fields: start_time, attendee_name, and attendee_email are all required.'
  }

  const start = wallClockToInstant(requestedStart, ctx.config.timezone)
  if (!start) {
    return 'Invalid start_time format. Use ISO 8601 (e.g., 2024-03-15T14:00:00).'
  }

  const startTime = start.toISOString()
  return {
    startTime,
    attendeeName,
    attendeeEmail,
    ...deriveBookingFields(args, ctx, startTime, attendeeName)
  }
}

/** Times on a date that are inside opening hours, free and still to come. */
async function findOpenSlots(
  ctx: AppointmentsToolContext,
  date: string,
  durationMinutes: number,
  excludeEventId?: string,
) {
  const accessToken = await getValidAccessToken(ctx.connection)
  const slots = await createProvider(ctx.connection, accessToken).checkAvailability({
    date,
    durationMinutes,
    timezone: ctx.config.timezone,
    availableHours: ctx.config.availableHours,
    availableDays: ctx.config.availableDays,
    bufferMinutes: ctx.config.bufferMinutes,
    excludeEventId
  })
  return slots.filter(slot => new Date(slot.start).getTime() > Date.now())
}

/**
 * Check a time right before it is written to the calendar. The model may skip
 * check_availability, invent a time, or use a list that has since gone stale.
 * Returns what to tell the model, or null when the time is free.
 */
async function rejectUnavailable(
  ctx: AppointmentsToolContext,
  startTime: string,
  durationMinutes: number,
  excludeEventId?: string,
): Promise<string | null> {
  const start = new Date(startTime)
  const slots = await findOpenSlots(
    ctx,
    localDate(start, ctx.config.timezone),
    durationMinutes,
    excludeEventId,
  )
  if (slots.some(slot => new Date(slot.start).getTime() === start.getTime())) {
    return null
  }
  const open = slots
    .slice(0, 8)
    .map(slot => formatSlotDisplay(slot.start, ctx.config.timezone))
  return `NOT booked: ${formatSlotDisplay(startTime, ctx.config.timezone)} is unavailable. ${
    open.length
      ? `Open times that day: ${open.join('; ')}.`
      : 'Nothing is open that day; try another date.'
  }`
}

function buildCheckAvailabilityTool(
  ctx: AppointmentsToolContext
): RegisteredTool {
  return {
    function: {
      name: 'check_availability',
      description:
        'Check calendar availability for a specific date. Returns available time slots for booking.',
      parameters: {
        type: 'object',
        properties: {
          date: {
            type: 'string',
            description:
              'The date to check availability for, in YYYY-MM-DD format.'
          },
          duration_minutes: {
            type: 'number',
            description: `Appointment duration in minutes. Default: ${ctx.config.defaultDurationMinutes}`
          }
        },
        required: ['date']
      }
    },
    execute: async args => {
      const date = String(args.date ?? '').trim()
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return 'Please provide a valid date in YYYY-MM-DD format.'
      }

      const durationMinutes =
        typeof args.duration_minutes === 'number' && args.duration_minutes > 0
          ? args.duration_minutes
          : ctx.config.defaultDurationMinutes

      try {
        const slots = await findOpenSlots(ctx, date, durationMinutes)

        if (slots.length === 0) {
          return `No available slots on ${date} for a ${durationMinutes}-minute appointment. Try a different date.`
        }

        const formatted = slots
          .map(
            (slot, i) =>
              `${i + 1}. ${formatSlotDisplay(slot.start, ctx.config.timezone)} — ${formatSlotDisplay(slot.end, ctx.config.timezone)}`
          )
          .join('\n')

        return `Available ${durationMinutes}-minute slots on ${date}:\n${formatted}`
      } catch (error) {
        return `Error checking availability: ${error instanceof Error ? error.message : 'Unknown error'}`
      }
    }
  }
}

function buildBookAppointmentTool(
  ctx: AppointmentsToolContext
): RegisteredTool {
  return {
    function: {
      name: 'book_appointment',
      description:
        'Book an appointment at a specific date and time. Always call check_availability first before using this tool.',
      parameters: {
        type: 'object',
        properties: {
          start_time: {
            type: 'string',
            description:
              `Appointment start time in ISO 8601 format, in ${ctx.config.timezone} time (e.g., 2024-03-15T14:00:00). Must be one of the times returned by check_availability.`
          },
          attendee_name: {
            type: 'string',
            description: 'Full name of the attendee.'
          },
          attendee_email: {
            type: 'string',
            description: 'Email address of the attendee.'
          },
          title: {
            type: 'string',
            description: 'Appointment title. Optional.'
          },
          description: {
            type: 'string',
            description: 'Appointment description or notes. Optional.'
          },
          duration_minutes: {
            type: 'number',
            description: `Duration in minutes. Default: ${ctx.config.defaultDurationMinutes}`
          }
        },
        required: ['start_time', 'attendee_name', 'attendee_email']
      }
    },
    execute: async args => {
      const parsed = parseBookingArgs(args, ctx)
      if (typeof parsed === 'string') return parsed

      try {
        // A retry after a timeout must find the booking it already made, not
        // be told that its own time is taken.
        const existing = await findActiveBookingByAttendee(
          ctx.agent.tenantId!,
          ctx.agent.id,
          parsed.attendeeEmail,
          parsed.startTime
        )
        if (existing) {
          if (ctx.visitor && existing.conversationId !== ctx.visitor.conversationId) return unavailable
          return `Already booked: ${formatSlotDisplay(existing.startTime, ctx.config.timezone)} for ${existing.attendeeName}.`
        }

        const rejection = await rejectUnavailable(
          ctx,
          parsed.startTime,
          parsed.durationMinutes
        )
        if (rejection) return rejection

        const accessToken = await getValidAccessToken(ctx.connection)
        const provider = createProvider(ctx.connection, accessToken)
        return await withCalendarLock(
          ctx.agent.tenantId!,
          ctx.connection.id,
          async db => {
            if (
              await slotTaken(
                ctx,
                db,
                provider,
                parsed.startTime,
                parsed.endTime
              )
            )
              return unavailable
            const result = await provider.createEvent({
              title: parsed.title,
              startTime: parsed.startTime,
              endTime: parsed.endTime,
              attendeeEmail: parsed.attendeeEmail,
              attendeeName: parsed.attendeeName,
              description: parsed.description,
              timezone: ctx.config.timezone,
              createMeetLink: ctx.config.createMeetLink
            })

            // Idempotent on (agent, start, email): a timeout-retry returns the
            // pre-existing active booking instead of creating a duplicate.
            const booking = await upsertBooking(
              {
                tenantId: ctx.agent.tenantId!,
                agentId: ctx.agent.id,
                calendarConnectionId: ctx.connection.id,
                conversationId: ctx.visitor?.conversationId,
                provider: ctx.connection.provider,
                externalEventId: result.eventId,
                title: parsed.title,
                startTime: parsed.startTime,
                endTime: parsed.endTime,
                timezone: ctx.config.timezone,
                attendeeName: parsed.attendeeName,
                attendeeEmail: parsed.attendeeEmail,
                description: parsed.description,
                meetLink: result.meetLink
              },
              db
            )

            ctx.onAppointmentChange?.(booking.id)
            // Format confirmation from the persisted booking (new or pre-existing).
            const lines = [
              `Appointment booked successfully!`,
              `Title: ${booking.title}`,
              `Time: ${formatSlotDisplay(booking.startTime, ctx.config.timezone)}`,
              `Duration: ${parsed.durationMinutes} minutes`,
              `Attendee: ${booking.attendeeName} (${booking.attendeeEmail})`
            ]
            if (booking.meetLink) {
              lines.push(`Google Meet: ${booking.meetLink}`)
            }
            lines.push(
              `A calendar invite has been sent to ${booking.attendeeEmail}.`
            )

            return lines.join('\n')
          }
        )
      } catch (error) {
        return `Error booking appointment: ${error instanceof Error ? error.message : 'Unknown error'}`
      }
    }
  }
}

function buildRescheduleAppointmentTool(
  ctx: AppointmentsToolContext
): RegisteredTool {
  return {
    function: {
      name: 'reschedule_appointment',
      description:
        'Reschedule an existing appointment to a new time. Requires the attendee email and original start time to find the booking.',
      parameters: {
        type: 'object',
        properties: {
          attendee_email: {
            type: 'string',
            description:
              'Email of the attendee whose appointment to reschedule.'
          },
          original_start_time: {
            type: 'string',
            description: 'Original appointment start time in ISO 8601 format.'
          },
          new_start_time: {
            type: 'string',
            description: 'New appointment start time in ISO 8601 format.'
          },
          duration_minutes: {
            type: 'number',
            description:
              'New duration in minutes. Optional — keeps original if omitted.'
          }
        },
        required: ['attendee_email', 'original_start_time', 'new_start_time']
      }
    },
    execute: async args => {
      const attendeeEmail = String(args.attendee_email ?? '').trim()
      const originalStartTime = wallClockToInstant(
        String(args.original_start_time ?? '').trim(),
        ctx.config.timezone
      )?.toISOString()
      const newStartTime = wallClockToInstant(
        String(args.new_start_time ?? '').trim(),
        ctx.config.timezone
      )?.toISOString()

      if (!attendeeEmail || !originalStartTime || !newStartTime) {
        return 'Missing required fields: attendee_email, original_start_time, and new_start_time.'
      }

      try {
        const accessToken = await getValidAccessToken(ctx.connection)
        const provider = createProvider(ctx.connection, accessToken)
        return await withCalendarLock(
          ctx.agent.tenantId!,
          ctx.connection.id,
          async db => {
            const booking = await findActiveBookingByAttendee(
              ctx.agent.tenantId!,
              ctx.agent.id,
              attendeeEmail,
              originalStartTime,
              db
            )

            if (
              !booking ||
              booking.calendarConnectionId !== ctx.connection.id ||
              (ctx.appointmentId && booking.id !== ctx.appointmentId) ||
              (ctx.visitor &&
                !(
                  await listVisitorBookings(
                    ctx.agent.tenantId!,
                    ctx.agent.id,
                    ctx.visitor.externalId,
                    db
                  )
                ).some(b => b.id === booking.id))
            ) {
              return `No active appointment found for ${attendeeEmail} at ${formatSlotDisplay(originalStartTime, ctx.config.timezone)}.`
            }

            // Calculate new end time
            const originalDuration =
              new Date(booking.endTime).getTime() -
              new Date(booking.startTime).getTime()
            const durationMs =
              typeof args.duration_minutes === 'number' &&
              args.duration_minutes > 0
                ? args.duration_minutes * 60_000
                : originalDuration
            const newEndTime = new Date(
              new Date(newStartTime).getTime() + durationMs
            ).toISOString()

            const rejection = await rejectUnavailable(ctx, newStartTime, durationMs / 60000, booking.externalEventId)
            if (rejection) return rejection
            if (
              await slotTaken(
                ctx,
                db,
                provider,
                newStartTime,
                newEndTime,
                booking
              )
            )
              return unavailable
            await provider.updateEvent(booking.externalEventId, {
              startTime: newStartTime,
              endTime: newEndTime,
              timezone: ctx.config.timezone
            })

            // Update booking record
            await setBookingStatus(
              ctx.agent.tenantId!,
              booking.id,
              {
                status: 'rescheduled',
                startTime: newStartTime,
                endTime: newEndTime
              },
              db
            )

            ctx.onAppointmentChange?.(booking.id)
            return [
              `Appointment rescheduled successfully!`,
              `Attendee: ${booking.attendeeName} (${attendeeEmail})`,
              `New time: ${formatSlotDisplay(newStartTime, ctx.config.timezone)}`,
              `Duration: ${Math.round(durationMs / 60_000)} minutes`,
              `An updated calendar invite has been sent.`
            ].join('\n')
          }
        )
      } catch (error) {
        return `Error rescheduling appointment: ${error instanceof Error ? error.message : 'Unknown error'}`
      }
    }
  }
}

function buildCancelAppointmentTool(
  ctx: AppointmentsToolContext
): RegisteredTool {
  return {
    function: {
      name: 'cancel_appointment',
      description:
        'Cancel an existing appointment. Requires the attendee email and start time to identify the booking.',
      parameters: {
        type: 'object',
        properties: {
          attendee_email: {
            type: 'string',
            description: 'Email of the attendee whose appointment to cancel.'
          },
          start_time: {
            type: 'string',
            description: 'Appointment start time in ISO 8601 format.'
          }
        },
        required: ['attendee_email', 'start_time']
      }
    },
    execute: async args => {
      const attendeeEmail = String(args.attendee_email ?? '').trim()
      const startTime = wallClockToInstant(
        String(args.start_time ?? '').trim(),
        ctx.config.timezone
      )?.toISOString()

      if (!attendeeEmail || !startTime) {
        return 'Missing required fields: attendee_email and start_time.'
      }

      try {
        const accessToken = await getValidAccessToken(ctx.connection)
        const provider = createProvider(ctx.connection, accessToken)
        return await withCalendarLock(
          ctx.agent.tenantId!,
          ctx.connection.id,
          async db => {
            const booking = await findActiveBookingByAttendee(
              ctx.agent.tenantId!,
              ctx.agent.id,
              attendeeEmail,
              startTime,
              db
            )

            if (
              !booking ||
              booking.calendarConnectionId !== ctx.connection.id ||
              (ctx.appointmentId && booking.id !== ctx.appointmentId) ||
              (ctx.visitor &&
                !(
                  await listVisitorBookings(
                    ctx.agent.tenantId!,
                    ctx.agent.id,
                    ctx.visitor.externalId,
                    db
                  )
                ).some(b => b.id === booking.id))
            ) {
              return `No active appointment found for ${attendeeEmail} at ${formatSlotDisplay(startTime, ctx.config.timezone)}.`
            }

            await provider.deleteEvent(booking.externalEventId)

            // Update booking record
            await setBookingStatus(
              ctx.agent.tenantId!,
              booking.id,
              {
                status: 'cancelled',
                cancelledAt: new Date().toISOString()
              },
              db
            )

            ctx.onAppointmentChange?.(booking.id)
            return [
              `Appointment cancelled successfully.`,
              `Title: ${booking.title}`,
              `Was scheduled: ${formatSlotDisplay(booking.startTime, ctx.config.timezone)}`,
              `Attendee: ${booking.attendeeName} (${attendeeEmail})`,
              `A cancellation notice has been sent.`
            ].join('\n')
          }
        )
      } catch (error) {
        return `Error cancelling appointment: ${error instanceof Error ? error.message : 'Unknown error'}`
      }
    }
  }
}

function buildListAppointmentsTool(
  ctx: AppointmentsToolContext
): RegisteredTool {
  return {
    function: {
      name: 'list_appointments',
      description:
        'List appointments for a specific date. Optionally filter by attendee email.',
      parameters: {
        type: 'object',
        properties: {
          date: {
            type: 'string',
            description:
              'The date to list appointments for, in YYYY-MM-DD format.'
          },
          attendee_email: {
            type: 'string',
            description:
              'Optional. Filter results to a specific attendee email.'
          }
        },
        required: ['date']
      }
    },
    execute: async args => {
      const date = String(args.date ?? '').trim()
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return 'Please provide a valid date in YYYY-MM-DD format.'
      }

      const attendeeEmail = args.attendee_email
        ? String(args.attendee_email).trim().toLowerCase()
        : null

      try {
        if (!ctx.visitor) return 'Visitor session required.'
        const bookings = (
              await listVisitorBookings(
                ctx.agent.tenantId!,
                ctx.agent.id,
                ctx.visitor.externalId
              )
            ).filter(
              b =>
                (!attendeeEmail ||
                  b.attendeeEmail.toLowerCase() === attendeeEmail) &&
                new Intl.DateTimeFormat('sv-SE', {
                  timeZone: ctx.config.timezone
                }).format(new Date(b.startTime)) === date
            )


        if (bookings.length === 0) {
          const suffix = attendeeEmail ? ` for ${attendeeEmail}` : ''
          return `No appointments found on ${date}${suffix}.`
        }

        const lines = [`Appointments on ${date}:`]
        bookings.forEach((b, i) => {
          const duration = Math.round(
            (new Date(b.endTime).getTime() - new Date(b.startTime).getTime()) /
              60_000
          )
          lines.push(
            `${i + 1}. ${formatSlotDisplay(b.startTime, ctx.config.timezone)} (${duration} min) — ${b.title} | ${b.attendeeName} (${b.attendeeEmail})`
          )
        })

        return lines.join('\n')
      } catch (error) {
        return `Error listing appointments: ${error instanceof Error ? error.message : 'Unknown error'}`
      }
    }
  }
}

/**
 * Build all appointment tools for an agent action with an active calendar connection.
 * Resolves the calendar connection from ctx.action.connectionId.
 */
export async function buildAppointmentsTools(
  ctx: ActionContext
): Promise<RegisteredTool[]> {
  const { agent, action } = ctx

  if (!action.connectionId) {
    return []
  }

  const connection = await getCalendarConnection(
    agent.tenantId!,
    action.connectionId
  )
  if (!connection) {
    return []
  }

  const config = action.config as AppointmentsConfig

  const toolCtx: AppointmentsToolContext = { ...ctx, agent, connection, config }

  return [
    buildCheckAvailabilityTool(toolCtx),
    buildBookAppointmentTool(toolCtx),
    buildRescheduleAppointmentTool(toolCtx),
    buildCancelAppointmentTool(toolCtx),
    ...(toolCtx.visitor ? [buildListAppointmentsTool(toolCtx)] : [])
  ]
}
