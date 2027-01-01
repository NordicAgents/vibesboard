import { expect, it } from 'vitest'
import { handoffOffset } from './agent-handoff-filter.ts'

it('starts at zero for an empty or single-page directory', () => {
  expect(handoffOffset(0, 0)).toBe(0)
  expect(handoffOffset(99, 5)).toBe(0)
})
it('can reach every agent beyond the first 50', () => {
  expect(handoffOffset(599, 3000)).toBe(2995)
  expect(handoffOffset(600, 3001)).toBe(3000)
})
it('clamps pages when selected agents are removed', () => {
  expect(handoffOffset(3, 10)).toBe(5)
})
