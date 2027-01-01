import { expect, it } from 'vitest'
import {
  mergeResponse,
  parseAnswers,
  responseStatus,
  responsesCsv
} from './collector-response.ts'
const fields = [
  { label: 'Name', required: true },
  { label: 'Day', required: true }
]
const start = {
  fields,
  values: { Name: 'Dana' },
  completed: false,
  at: '2027-01-02T00:00:00Z'
}
it('tracks partial, closed, completed and corrected answers without losing history', () => {
  const partial = mergeResponse(null, start)
  expect(responseStatus(partial, null)).toBe('In progress')
  expect(responseStatus(partial, '2027-01-03')).toBe('Incomplete')
  const full = mergeResponse(partial, {
    ...start,
    values: { Day: 'Monday' },
    completed: true
  })
  expect(responseStatus(full, null)).toBe('Completed')
  const changed = mergeResponse(full, { ...start, values: { Day: 'Tuesday' } })
  expect(responseStatus(changed, null)).toBe('Updated')
  expect(changed.answers).toEqual({ Name: 'Dana', Day: 'Tuesday' })
  expect(changed.history[0]).toMatchObject({
    field: 'Day',
    before: 'Monday',
    after: 'Tuesday'
  })
  expect(
    mergeResponse(changed, { ...start, values: { Day: 'Tuesday' } }).history
  ).toHaveLength(1)
})
it('requires all mandatory fields and ignores invented values', () => {
  expect(
    mergeResponse(null, { ...start, completed: true }).completedAt
  ).toBeFalsy()
  expect(
    parseAnswers('<!--ANSWERS:{"Day":"Monday","Name":"Bob"}-->', 'Monday')
  ).toEqual({ Day: 'Monday' })
  expect(parseAnswers('<!--ANSWERS:{bad}-->', 'bad')).toEqual({})
})
it('escapes spreadsheet formulas, commas and quotes', () => {
  const csv = responsesCsv(['Name', 'Day'], [['=2+2', 'a, "b"']])
  expect(csv).toContain(`"'=2+2","a, ""b"""`)
})
