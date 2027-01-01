import { it, expect } from 'vitest'
import { replySuggestions } from './reply-suggestions.ts'

const marker = '<!-- SUGGESTIONS: {"suggestions":["A","A","B","C","D","E"]} -->'
it.each([1, 2, 3, 4, 5])('honors a limit of %i', count => {
  expect(replySuggestions(marker, count)).toEqual(
    ['A', 'B', 'C', 'D', 'E'].slice(0, count)
  )
})
it('ignores malformed and blank suggestions', () => {
  expect(replySuggestions('<!--SUGGESTIONS:{bad}-->', 3)).toEqual([])
  expect(
    replySuggestions('<!--SUGGESTIONS:{"suggestions":[null," ", "OK"]}-->', 4)
  ).toEqual(['OK'])
})
