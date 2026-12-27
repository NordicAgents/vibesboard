import assert from 'node:assert/strict'
import test from 'node:test'
import {
  agentForm,
  agentPayload,
  bookingPayload,
  availableCode,
  invitation,
  canManage,
  contactUrl,
  initialSchedule,
  meetingUrl,
  appointmentTime,
  schedulePayload,
  uploadDocument,
  wallTime
} from './model.ts'
import type { Api } from '../api'

const draft = {
  ...agentForm(),
  name: '  Support  ',
  instructions: 'Answer customer questions.'
}
test('create defaults to private and rejects short names or instructions', () => {
  assert.equal(agentPayload(draft).name, 'Support')
  assert.equal(agentPayload(draft).allowAnonymous, false)
  assert.throws(() => agentPayload({ ...draft, name: ' A ' }), /name/i)
  assert.throws(
    () => agentPayload({ ...draft, instructions: 'hi' }),
    /instructions/i
  )
})
test('edits only submit changed fields and preserve unedited integrations, files and access', () => {
  const edit = { ...draft, greetingText: 'Hello' }
  assert.deepEqual(agentPayload(edit, draft), { greetingText: 'Hello' })
  assert.deepEqual(agentPayload(draft, edit), { greetingText: null })
  assert.deepEqual(agentPayload(draft, draft), {})
})
test('limits must match the API schema', () => {
  assert.deepEqual(agentPayload({ ...draft, maxResponses: '500' }, draft), {
    maxResponses: 500
  })
  for (const v of ['0', '501', '-1', '2.2', 'abc']) {
    assert.throws(() => agentPayload({ ...draft, maxResponses: v }))
  }
})
test('agent management is limited to the workspace admin and the agent owner', () => {
  assert.equal(canManage('MEMBER', 'alice', 'bob'), false)
  assert.equal(canManage('MEMBER', 'alice', 'alice'), true)
  assert.equal(canManage('TENANT_ADMIN', 'alice', 'bob'), true)
  assert.equal(canManage('SUPER_ADMIN', 'alice', 'bob'), true)
})
test('schedule validation prevents invalid appointments', () => {
  const schedule = {
    ...initialSchedule(),
    enabled: true,
    calendarConnectionId: 'cal',
    timezone: 'Asia/Kolkata'
  }
  assert.equal(schedulePayload(schedule, '30', '5').bufferMinutes, 5)
  assert.throws(() => schedulePayload(schedule, '4', '5'))
  assert.throws(() => schedulePayload(schedule, '30', '121'))
  assert.throws(() =>
    schedulePayload({ ...schedule, calendarConnectionId: null }, '30', '5')
  )
  assert.throws(() =>
    schedulePayload({ ...schedule, timezone: 'Nowhere' }, '30', '5')
  )
  assert.throws(() =>
    schedulePayload({ ...schedule, availableDays: [] }, '30', '5')
  )
  for (const end of ['08:00', '09:00', '26:00', '14:66']) {
    assert.throws(() =>
      schedulePayload(
        { ...schedule, availableHours: { start: '09:00', end } },
        '30',
        '5'
      )
    )
  }
})
test('booking times are wall clock values and guest contact links cannot inject URL options', () => {
  assert.equal(wallTime('2026-04-22T14:10:00.000Z'), '2026-04-22 · 14:10')
  assert.equal(contactUrl('phone', '+1 (212) 555-1234'), 'tel:+12125551234')
  assert.equal(contactUrl('phone', '123#456'), null)
  assert.equal(
    contactUrl('email', 'guest@example.com'),
    'mailto:guest@example.com'
  )
  assert.equal(
    contactUrl('email', 'guest@example.com?bcc=someone@example.com'),
    null
  )
})
const doc = {
  fileSize: 128,
  fileName: 'guide.pdf',
  mimeType: 'application/pdf'
}
test('signed upload authorizes, uploads and only then registers the agent-scoped key', async () => {
  const calls: string[] = []
  const api: Api = async <T>(path: string, req?: RequestInit) => {
    calls.push(path)
    assert.equal(req?.method, 'POST')
    const body = JSON.parse(String(req?.body))
    if (path.endsWith('upload-url')) {
      assert.deepEqual(body, {
        fileSize: 128,
        fileName: 'guide.pdf',
        contentType: 'application/pdf'
      })
      return {
        uploadUrl: 'https://storage.example/signed',
        fileKey: 'agent/a/guide.pdf'
      } as T
    }
    assert.deepEqual(body, {
      files: [{ ...doc, fileKey: 'agent/a/guide.pdf' }]
    })
    return {} as T
  }
  await uploadDocument(api, 'a', doc, async url => {
    calls.push(url)
    return true
  })
  assert.deepEqual(calls, [
    '/api/agents/a/files/upload-url',
    'https://storage.example/signed',
    '/api/agents/a/files'
  ])
})
test('failed, insecure or invalid uploads can never be registered', async () => {
  let puts = 0
  const api: Api = async <T>(path: string) => {
    assert.ok(path.endsWith('upload-url'))
    return { uploadUrl: 'http://example.org/file', fileKey: 'key' } as T
  }
  const put = async () => {
    puts++
    return false
  }
  await assert.rejects(uploadDocument(api, 'a', doc, put), /HTTPS/)
  await assert.rejects(
    uploadDocument(api, 'a', { ...doc, fileSize: 10485761 }, put),
    /10 MB/
  )
  await assert.rejects(
    uploadDocument(api, 'a', { ...doc, fileName: '../payload' }, put),
    /name/
  )
  assert.equal(puts, 0)
  await assert.rejects(
    uploadDocument(
      async <T>() =>
        ({ uploadUrl: 'https://example.org', fileKey: 'key' }) as T,
      'a',
      doc,
      put
    ),
    /upload/i
  )
  assert.equal(puts, 1)
})

test('calendar events are absolute instants in the selected calendar zone', () => {
  assert.match(
    appointmentTime('2026-04-22T14:10:00.000Z', 'Asia/Kolkata'),
    /19:40/
  )
  assert.match(
    appointmentTime('2026-04-22T14:10:00.000Z', 'invalid zone'),
    /14:10/
  )
})
test('only Google Meet links can open from the meeting button', () => {
  const url = 'https://meet.google.com/abc-defg-hij'
  assert.equal(meetingUrl(url), url)
  for (const value of [
    null,
    'javascript:alert(1)',
    'https://meet.google.com.evil.example',
    'https://meet.google.com@evil.example',
    'http://meet.google.com/abc-defg-hij'
  ])
    assert.equal(meetingUrl(value), null)
})
test('collector fields are validated, keep mapping IDs and are ordered consistently', () => {
  const mode = 'collector' as const
  const field = {
    id: 'customer_email',
    label: ' Email ',
    type: 'email' as const,
    required: true,
    order: 4
  }
  assert.throws(
    () => agentPayload({ ...draft, mode, collectionFields: [] }),
    /field/
  )
  assert.throws(
    () =>
      agentPayload({
        ...draft,
        mode,
        collectionFields: [{ ...field, label: ' ' }]
      }),
    /label/
  )
  assert.throws(
    () =>
      agentPayload({
        ...draft,
        mode,
        collectionFields: [{ ...field, type: 'choice', choices: ['only'] }]
      }),
    /choice/
  )
  const data = agentPayload({ ...draft, mode, collectionFields: [field] })
  assert.deepEqual(data.collectionFields, [
    { ...field, label: 'Email', order: 0 }
  ])
  assert.equal(data.mode, mode)
})
test('notification settings are sent only on change and never include webhook credentials', () => {
  const config = {
    ...draft.notificationConfig,
    webhook: {
      enabled: true,
      url: 'https://example.org',
      secret: 'must not send'
    }
  }
  const original = { ...draft, notificationConfig: config }
  assert.deepEqual(agentPayload({ ...original, name: 'Sales' }, original), {
    name: 'Sales'
  })
  const change = agentPayload(
    { ...original, notificationConfig: { ...config, enabled: true } },
    original
  )
  assert.equal(change.notificationConfig?.enabled, true)
  assert.deepEqual(change.notificationConfig?.webhook, {
    enabled: true,
    url: 'https://example.org'
  })
  assert.throws(
    () =>
      agentPayload({
        ...draft,
        notificationConfig: { ...config, enabled: true, events: [] }
      }),
    /event/
  )
})
test('a bookable resource requires a valid time zone, a selected connected calendar, and a name', () => {
  const item = {
    id: 'r',
    name: ' Room 1 ',
    calendarConnectionId: 'a',
    calendarId: 'room@example.com',
    calendarName: 'Room 1',
    timezone: 'Europe/Oslo'
  }
  const booking = { enabled: true, resources: [item] }
  assert.equal(bookingPayload(booking, ['a']).resources[0].name, 'Room 1')
  assert.throws(() => bookingPayload(booking, ['elsewhere']), /calendar/)
  assert.throws(
    () => bookingPayload({ ...booking, resources: [] }, []),
    /resource/
  )
  assert.throws(
    () =>
      bookingPayload({ ...booking, resources: [{ ...item, name: ' ' }] }, [
        'a'
      ]),
    /name/
  )
  assert.throws(
    () =>
      bookingPayload(
        { ...booking, resources: [{ ...item, timezone: 'invalid zone' }] },
        ['a']
      ),
    /time zone/
  )
  assert.throws(
    () =>
      bookingPayload({ ...booking, resources: [{ ...item, calendarId: '' }] }, [
        'a'
      ]),
    /calendar/
  )
  assert.equal(
    bookingPayload({ ...booking, enabled: false }, []).enabled,
    false
  )
})
test('guest codes expire, respect use counts and default to a single use', () => {
  const now = Date.parse('2026-04-22T12:00:00Z')
  const valid = { revoked: false, expiresAt: null, usedCount: 0, maxUses: 1 }
  assert.equal(availableCode(valid, now), true)
  assert.equal(availableCode({ ...valid, revoked: true }, now), false)
  assert.equal(availableCode({ ...valid, usedCount: 1 }, now), false)
  assert.equal(availableCode({ ...valid, expiresAt: 'bad date' }, now), false)
  assert.deepEqual(invitation('1', '7', now), {
    maxUses: 1,
    expiresAt: '2026-04-29T12:00:00.000Z'
  })
  assert.throws(() => invitation('0', '7', now))
  assert.throws(() => invitation('10', '-1', now))
})

test('storage upload errors never show signed URLs or temporary authorization values', async () => {
  const api: Api = async <T>() =>
    ({ uploadUrl: 'https://storage.example?token=secret', fileKey: 'a' }) as T
  await assert.rejects(
    uploadDocument(api, 'agent', doc, async url => {
      throw new Error('Request failed to ' + url)
    }),
    error => error instanceof Error && !error.message.includes('secret')
  )
})

test('agent memory changes are opt-in edits for existing agents only', () => {
  assert.deepEqual(agentPayload({ ...draft, memoryEnabled: true }, draft), {
    memoryEnabled: true
  })
  assert.equal('memoryEnabled' in agentPayload(draft), false)
})
