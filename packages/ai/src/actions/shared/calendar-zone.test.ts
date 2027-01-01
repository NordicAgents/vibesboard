import { expect, it, vi } from 'vitest'
import { parseCalendarTime, checkFreeBusy, resolveCalendarZone } from './calendar.ts'
import { fetchWithRetry } from '@vibesboard/utils'
vi.mock('@vibesboard/utils', () => ({ fetchWithRetry: vi.fn() }))
it('uses calendar-local midnight across winter and summer', () => {
  expect(
    parseCalendarTime('2027-01-17T00:00', 'Europe/Stockholm').toISOString()
  ).toBe('2027-01-16T23:00:00.000Z')
  expect(
    parseCalendarTime('2027-06-17T00:00', 'Europe/Stockholm').toISOString()
  ).toBe('2027-06-16T22:00:00.000Z')
  expect(
    parseCalendarTime('2027-03-28T02:30', 'Europe/Stockholm').getTime()
  ).toBeNaN()
})
it('does not report calendar errors as open dates', async () => {
  vi.mocked(fetchWithRetry).mockResolvedValue(
    Response.json({
      calendars: { cal: { errors: [{ reason: 'notFound' }], busy: [] } }
    })
  )
  await expect(
    checkFreeBusy('test', 'cal', new Date(), new Date())
  ).rejects.toThrow()
})

it('resolves an older calendar without overwriting an explicit UTC choice', async () => {
  vi.mocked(fetchWithRetry).mockClear().mockResolvedValueOnce(
    Response.json({ timeZone: 'Europe/Stockholm' })
  )
  expect(await resolveCalendarZone('token', 'room@example.com')).toBe('Europe/Stockholm')
  expect(fetchWithRetry).toHaveBeenCalledWith(
    'https://www.googleapis.com/calendar/v3/users/me/calendarList/room%40example.com',
    expect.anything()
  )
  expect(await resolveCalendarZone('token', 'primary', 'UTC')).toBe('UTC')
  expect(fetchWithRetry).toHaveBeenCalledTimes(1)
})

it('rejects missing calendar timezone metadata instead of guessing UTC', async () => {
  vi.mocked(fetchWithRetry).mockResolvedValueOnce(Response.json({}))
  await expect(resolveCalendarZone('token', 'primary')).rejects.toThrow('timezone')
})
