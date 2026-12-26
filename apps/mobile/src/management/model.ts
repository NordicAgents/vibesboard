import type { Api } from '../api'

export type Scope = {
  api: Api
  tenantId: string
  role: string
  userId: string
  isPersonal: boolean
}
export type Schedule = {
  enabled: boolean
  calendarConnectionId: string | null
  defaultDurationMinutes: number
  bufferMinutes: number
  timezone: string
  availableHours: { start: string; end: string }
  availableDays: number[]
  meetingTitleTemplate: string
  meetingDescription?: string
  createMeetLink: boolean
}

export type CollectionField = {
  id: string
  type: 'text' | 'email' | 'phone' | 'number' | 'long_text' | 'choice'
  label: string
  required: boolean
  order: number
  choices?: string[]
  description?: string
}
export type Events = 'completed' | 'handoff' | 'agent_handoff'
export type NotificationConfig = {
  enabled: boolean
  events: Events[]
  inApp: { enabled: boolean }
  email: { enabled: boolean; address?: string | null }
  webhook: { enabled: boolean; url?: string | null }
}
const defaultNotifications: NotificationConfig = {
  enabled: false,
  events: ['handoff', 'completed'],
  inApp: { enabled: true },
  email: { enabled: false },
  webhook: { enabled: false }
}
export type Agent = {
  collectionFields?: CollectionField[]
  notificationConfig?: NotificationConfig
  dataConfig?: { fieldMappings?: { collectionFieldId: string }[] }

  id: string
  userId: string
  tenantId: string
  name: string
  instructions: string
  greetingText: string | null
  mode: 'provider' | 'collector'
  maxResponses: number | null
  maxAgentResponses: number | null
  totalResponseCount: number
  allowAnonymous: boolean
  hasAccessPassword?: boolean
  memoryEnabled?: boolean
  fileKeys: string[]
  quickSuggestionsMode: 'off' | 'smart' | 'always'
  retrievalStrategy: 'direct' | 'rag' | 'bash'
  schedulingConfig?: Schedule
  bookingConfig?: BookingConfig
  updatedAt: string
}

export function isAdmin(role: string) {
  return role === 'TENANT_ADMIN' || role === 'SUPER_ADMIN'
}

export function canManage(role: string, userId: string, ownerId: string) {
  return isAdmin(role) || userId === ownerId
}

export function agentForm(a?: Agent) {
  return {
    memoryEnabled: a?.memoryEnabled ?? false,
    mode: a?.mode ?? 'provider',
    collectionFields: a?.collectionFields ?? [],
    notificationConfig: a?.notificationConfig ?? defaultNotifications,
    name: a?.name ?? '',
    instructions: a?.instructions ?? '',
    greetingText: a?.greetingText ?? '',
    allowAnonymous: a?.allowAnonymous ?? false,
    maxResponses: String(a?.maxResponses ?? ''),
    maxAgentResponses: String(a?.maxAgentResponses ?? ''),
    quickSuggestionsMode: a?.quickSuggestionsMode ?? 'smart',
    retrievalStrategy: a?.retrievalStrategy ?? 'direct'
  }
}

function integer(value: string, label: string, min: number, max: number) {
  const num = Number(value)
  if (!/^\d+$/.test(value) || num < min || num > max) {
    throw new Error(`${label} must be a whole number from ${min} to ${max}.`)
  }
  return num
}

type Draft = ReturnType<typeof agentForm>

function bounded(value: string, label: string, min: number, max: number) {
  const text = value.trim()
  if (text.length < min || text.length > max)
    throw new Error(
      `${label} must be ${min}–${max.toLocaleString('en-US')} characters.`
    )
  return text
}

function limit(value: string, label: string, max: number) {
  return value ? integer(value, label, 1, max) : null
}

function fieldPayload(field: CollectionField, order: number) {
  const label = field.label.trim()
  if (!label) throw new Error('Every field needs a label.')
  if (field.type !== 'choice') {
    const cleaned = { ...field, label, order }
    delete cleaned.choices
    return cleaned
  }
  const choices =
    field.choices?.map(value => value.trim()).filter(Boolean) ?? []
  if (new Set(choices).size < 2)
    throw new Error('Add two or more distinct choices.')
  return { ...field, label, order, choices }
}

function collectionPayload(fields: CollectionField[]) {
  if (!fields.length) throw new Error('Add a field to collect.')
  return fields.map(fieldPayload)
}

function notificationPayload(config: NotificationConfig): NotificationConfig {
  const { enabled, events, inApp, email, webhook } = config
  if (enabled && !events.length)
    throw new Error('Select at least one notification event.')
  if (enabled && !inApp.enabled && !email.enabled && !webhook.enabled)
    throw new Error('Enable an alert channel.')
  return {
    enabled,
    events,
    inApp,
    email,
    webhook: { enabled: webhook.enabled, url: webhook.url }
  }
}

const verbatim = [
  'allowAnonymous',
  'quickSuggestionsMode',
  'retrievalStrategy',
  'mode'
] as const

// Avoid replaying stale data, in particular public access, after another editor saves.
export function agentPayload(form: Draft, before?: Draft): Partial<Agent> {
  const changed = (key: keyof Draft) => !before || form[key] !== before[key]
  const payload: Partial<Agent> = {}
  if (changed('name')) payload.name = bounded(form.name, 'Name', 2, 120)
  if (changed('instructions'))
    payload.instructions = bounded(
      form.instructions,
      'Instructions',
      10,
      20000
    )
  for (const key of verbatim)
    if (changed(key)) Object.assign(payload, { [key]: form[key] })
  if (changed('greetingText'))
    payload.greetingText = form.greetingText.trim() || null
  if (changed('maxResponses'))
    payload.maxResponses = limit(form.maxResponses, 'Conversation limit', 500)
  if (changed('maxAgentResponses'))
    payload.maxAgentResponses = limit(
      form.maxAgentResponses,
      'Agent limit',
      100000
    )
  if (before && changed('memoryEnabled'))
    payload.memoryEnabled = form.memoryEnabled
  if (
    form.mode === 'collector' &&
    (changed('collectionFields') || changed('mode'))
  )
    payload.collectionFields = collectionPayload(form.collectionFields)
  if (changed('notificationConfig'))
    payload.notificationConfig = notificationPayload(form.notificationConfig)
  return payload
}

export function initialSchedule(): Schedule {
  return {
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
}

export function schedulePayload(
  schedule: Schedule,
  minutes: string,
  buffer: string
) {
  if (schedule.enabled && !schedule.calendarConnectionId)
    throw new Error('Select a connected calendar.')
  if (schedule.enabled && !schedule.availableDays.length)
    throw new Error('Select at least one day.')
  const clock = /^([01]\d|2[0-3]):[0-5]\d$/
  const { start, end } = schedule.availableHours
  if (!clock.test(start) || !clock.test(end) || end <= start)
    throw new Error('Use 24-hour times with the start before the end.')
  const timezone = schedule.timezone.trim()
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone })
  } catch {
    throw new Error('Enter a valid time zone, such as Asia/Kolkata.')
  }
  return {
    ...schedule,
    timezone,
    defaultDurationMinutes: integer(minutes, 'Meeting length', 5, 480),
    bufferMinutes: integer(buffer, 'Buffer', 0, 120)
  }
}

// The API stores the resource's wall clock as UTC. Do not shift to the device's zone.
export function wallTime(value: string) {
  return value.slice(0, 16).replace('T', ' · ')
}

export function contactUrl(kind: 'phone' | 'email', value: string) {
  if (kind === 'email')
    return /^[\w.+-]+@[\w.-]+\.[\w-]+$/.test(value) ? 'mailto:' + value : null
  const number = value.replace(/[ ()-]/g, '')
  return /^\+?\d{3,18}$/.test(number) ? 'tel:' + number : null
}

export function json(
  method: 'POST' | 'PATCH' | 'PUT',
  body: unknown
): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }
}

export type DocumentMeta = {
  fileName: string
  fileSize: number
  mimeType: string
}

export async function uploadDocument(
  api: Api,
  agentId: string,
  doc: DocumentMeta,
  put: (url: string) => Promise<boolean>
) {
  const { fileName, fileSize, mimeType } = doc
  if (!fileName || fileName.includes('..') || /[/\\]/.test(fileName))
    throw new Error('Use a simple file name without path separators.')
  if (
    !Number.isInteger(fileSize) ||
    fileSize < 1 ||
    fileSize > 10 * 1024 * 1024
  )
    throw new Error('Choose a non-empty file up to 10 MB.')
  const endpoint = '/api/agents/' + encodeURIComponent(agentId) + '/files'
  const { uploadUrl, fileKey } = await api<{
    uploadUrl: string
    fileKey: string
  }>(
    endpoint + '/upload-url',
    json('POST', { fileName, fileSize, contentType: mimeType })
  )
  if (new URL(uploadUrl).protocol !== 'https:')
    throw new Error('Storage must use HTTPS.')
  // A signed URL carries its own authorization. Never attach a session to this request.
  if (!(await put(uploadUrl).catch(() => false)))
    throw new Error('File upload failed. Choose the file again to retry.')
  await api(
    endpoint,
    json('POST', { files: [{ fileKey, fileName, fileSize, mimeType }] })
  )
}

export function appointmentTime(value: string, timezone: string) {
  const date = new Date(value)
  try {
    return date.toLocaleString(undefined, {
      timeZone: timezone,
      dateStyle: 'medium',
      timeStyle: 'short',
      hourCycle: 'h23'
    })
  } catch {
    return wallTime(value) + ' UTC'
  }
}

export function meetingUrl(value: string | null) {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.origin === 'https://meet.google.com' &&
      !url.username &&
      !url.password
      ? url.href
      : null
  } catch {
    return null
  }
}

export type Resource = {
  id: string
  name: string
  calendarConnectionId: string
  calendarId: string
  calendarName: string
  timezone: string
}
export type BookingConfig = {
  enabled: boolean
  resources: Resource[]
  mode?: 'enquiry' | 'direct'
  eventTitleTemplate?: string
  eventTimeMode?: 'all-day' | 'timed'
  overlapProtection?: boolean
}

export function bookingPayload(config: BookingConfig, connectedIds: string[]) {
  if (config.enabled && !config.resources.length)
    throw new Error('Add a resource to enable booking.')
  const resources = config.resources.map(resource => {
    const name = resource.name.trim()
    if (!name) throw new Error('Each resource needs a name.')
    if (
      !resource.calendarId ||
      (!connectedIds.includes(resource.calendarConnectionId) && config.enabled)
    )
      throw new Error('Choose an active calendar for ' + name + '.')
    const timezone = resource.timezone.trim()
    try {
      new Intl.DateTimeFormat('en', { timeZone: timezone })
    } catch {
      throw new Error('Enter a valid time zone for ' + name + '.')
    }
    return { ...resource, name, timezone }
  })
  return { ...config, resources }
}

type CodeLimits = {
  revoked: boolean
  expiresAt: string | null
  usedCount: number
  maxUses: number | null
}
export type Invite = CodeLimits & { id: string; code: string }
export function availableCode(code: CodeLimits, now: number) {
  return (
    !code.revoked &&
    (code.expiresAt === null || Date.parse(code.expiresAt) > now) &&
    (code.maxUses === null || code.usedCount < code.maxUses)
  )
}
export function invitation(uses: string, days: string, now: number) {
  const maxUses = integer(uses, 'Uses', 1, 2147483647)
  const lifetime = integer(days, 'Days', 1, 365)
  return {
    maxUses,
    expiresAt: new Date(now + lifetime * 86400000).toISOString()
  }
}
