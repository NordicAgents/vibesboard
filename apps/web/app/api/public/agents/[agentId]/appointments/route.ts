import { isTenantSuspended } from '@vibesboard/adapter-postgres/tenant-status'
import { VISITOR_TOKEN_HEADER, signVisitorToken } from '@/lib/visitor-token'
import { z } from 'zod'
import { getAgentById } from '@vibesboard/agents/server'
import { ensureConversation } from '@vibesboard/agents/conversations'
import { buildAppointmentsTools } from '@vibesboard/ai/actions/appointments/tools'
import { isFeatureEnabled } from '@vibesboard/policy/features'
import {
  consumeRateLimit,
  getRateLimitSalt,
  getTrustedClientAddress
} from '@vibesboard/policy/rate-limit'
import { listVisitorBookings } from '@vibesboard/scheduling/bookings'
import {
  getCalendarConnection,
  getValidAccessToken
} from '@vibesboard/scheduling/connections'
import { createProvider } from '@vibesboard/scheduling/providers'
import { hasValidAccessCookie } from '@/lib/access-gate'
import {
  getExternalSessionId,
  ensureExternalSessionId
} from '@/lib/agent-cookies'

const slot = z.object({ date: z.string().date(), start: z.string().datetime() })
const target = { id: z.string().uuid(), original: z.string().datetime() }
const requestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }),
  z.object({
    action: z.literal('slots'),
    date: z.string().date(),
    id: z.string().uuid().optional()
  }),
  slot.extend({
    action: z.literal('book'),
    name: z.string().trim().min(1).max(100),
    email: z.string().trim().email().max(254)
  }),
  slot.extend({ action: z.literal('move'), ...target }),
  z.object({ action: z.literal('cancel'), ...target })
])
const fail = (error: string, status = 400) =>
  Response.json({ error }, { status })
const conflict = () =>
  fail('That time is no longer available. Choose another time.', 409)

export async function POST(
  req: Request,
  { params }: { params: Promise<{ agentId: string }> }
) {
  if (!req.headers.get('content-type')?.startsWith('application/json'))
    return fail('Expected JSON.', 415)
  const body = await req.json().catch(() => null)
  const parsed = requestSchema.safeParse(body)
  if (!parsed.success)
    return fail('Check the date, name and email and try again.')
  const input = parsed.data
  const { agentId } = await params
  const agent = await getAgentById(agentId)
  const config = agent?.schedulingConfig
  if (
    !agent ||
    !config?.enabled ||
    !config.calendarConnectionId ||
    !(await isFeatureEnabled(agent.tenantId, 'AGENT_ACTIONS'))
  )
    return fail('Scheduling is unavailable.', 404)
  if (await isTenantSuspended(agent.tenantId))
    return fail('This agent is not available right now.', 403)
  if (!agent.allowAnonymous && !(await hasValidAccessCookie(agentId)))
    return fail('Sign in to continue.', 403)
  if (input.action === 'book' && !(await getExternalSessionId(agentId)))
    return fail('Allow cookies and refresh the times before booking.', 403)
  if (
    (input.action === 'slots' ||
      input.action === 'book' ||
      input.action === 'move') &&
    (body.timezone !== config.timezone ||
      body.minutes !== config.defaultDurationMinutes)
  )
    return fail(
      'The schedule changed. Reload this page to see the latest times.',
      412
    )
  const externalId = await ensureExternalSessionId(agentId, {
    crossOrigin: body.embed === true
  })
  const tenantId = agent.tenantId
  const connectionId = config.calendarConnectionId
  const address = getTrustedClientAddress(req.headers)
  const write = input.action !== 'slots' && input.action !== 'list'
  const limit = await consumeRateLimit({
    scope: 'appointments:' + agentId + (write ? ':write' : ':read'),
    identifier: address || externalId,
    salt: getRateLimitSalt(),
    limit: write ? 10 : 60,
    windowMs: 60000
  })
  if (!limit.allowed) return fail('Please wait a minute and try again.', 429)
  try {
    const session =
      body.embed === true
        ? {
            headers: {
              [VISITOR_TOKEN_HEADER]: signVisitorToken(externalId, agentId)
            }
          }
        : undefined
    const upcoming = async () =>
      (await listVisitorBookings(tenantId, agentId, externalId)).filter(
        b =>
          b.calendarConnectionId === connectionId &&
          Date.parse(b.startTime) > Date.now()
      )
    const mine =
      'id' in input && input.id
        ? (await upcoming()).find(b => b.id === input.id)
        : undefined
    if (
      'id' in input &&
      input.id &&
      (!mine || ('original' in input && mine.startTime !== input.original))
    )
      return fail('This appointment changed. Open My appointments again.', 409)
    const present = (b: Awaited<ReturnType<typeof upcoming>>[number]) => ({
      id: b.id,
      start: b.startTime,
      end: b.endTime,
      name: b.attendeeName,
      email: b.attendeeEmail,
      meet: b.meetLink?.startsWith('https://meet.google.com/')
        ? b.meetLink
        : undefined
    })
    if (input.action === 'list')
      return Response.json(
        { appointments: (await upcoming()).map(present) },
        session
      )
    if (input.action !== 'cancel') {
      const connection = await getCalendarConnection(tenantId, connectionId)
      if (!connection || connection.status !== 'active')
        return fail('The calendar needs to be reconnected.', 503)
      const provider = createProvider(
        connection,
        await getValidAccessToken(connection)
      )
      const durationMinutes = mine
        ? (Date.parse(mine.endTime) - Date.parse(mine.startTime)) / 60000
        : config.defaultDurationMinutes
      const slots = (
        await provider.checkAvailability({
          ...config,
          date: input.date,
          durationMinutes,
          excludeEventId: mine?.externalEventId ?? undefined
        })
      ).filter(s => Date.parse(s.start) > Date.now())
      if (input.action === 'slots')
        return Response.json({ slots: slots.map(s => s.start) }, session)
      if (!slots.some(s => s.start === input.start)) return conflict()
    }
    const conversation = await ensureConversation({
      tenantId,
      agentId,
      externalId
    })
    let changed: string | undefined
    const tools = await buildAppointmentsTools({
      agent,
      action: {
        id: 'appointments',
        type: 'appointments',
        enabled: true,
        config,
        connectionId
      },
      visitor: { externalId, conversationId: conversation.id },
      appointmentId: mine?.id,
      onAppointmentChange: id => {
        changed = id
      }
    })
    const name =
      input.action === 'book'
        ? 'book_appointment'
        : input.action === 'move'
          ? 'reschedule_appointment'
          : 'cancel_appointment'
    const tool = tools.find(t => t.function.name === name)
    if (!tool) return fail('The calendar needs to be reconnected.', 503)
    const args =
      input.action === 'book'
        ? {
            start_time: input.start,
            attendee_name: input.name,
            attendee_email: input.email.toLowerCase()
          }
        : input.action === 'move'
          ? {
              attendee_email: mine!.attendeeEmail,
              original_start_time: mine!.startTime,
              new_start_time: input.start
            }
          : { attendee_email: mine!.attendeeEmail, start_time: mine!.startTime }
    const result = await tool.execute(args, {})
    if (!changed)
      return result.startsWith('This time is unavailable')
        ? conflict()
        : fail(
            'Could not confirm the change. Check My appointments before trying again.',
            503
          )
    if (input.action === 'cancel') return Response.json({ cancelled: true })
    const saved = (await upcoming()).find(b => b.id === changed)
    return saved
      ? Response.json({ appointment: present(saved) })
      : fail('Please check My appointments.', 409)
  } catch {
    return fail(
      'Could not reach the calendar. Check My appointments before trying again.',
      503
    )
  }
}
