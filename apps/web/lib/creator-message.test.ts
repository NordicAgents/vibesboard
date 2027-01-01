import { expect, it } from 'vitest'
import { visibleReply, firstFilePrompt } from './creator-message.ts'

it('keeps draft data out of streaming replies', () => {
  const block = '~~~agentupdate\n{"name":"QA"}\n~~~'
  for (let i = 1; i <= block.length; i++) {
    expect(visibleReply('Ready ' + block.slice(0, i))).toBe('Ready')
  }
  expect(visibleReply('~~~agentcreated\n{}\n~~~Done')).toBe('Done')
  expect(visibleReply('About ~10 minutes')).toBe('About ~10 minutes')
})
it('only suggests a file-only opener for a successful initial upload', () => {
  expect(firstFilePrompt(0, 1)).toContain('uploaded')
  expect(firstFilePrompt(0, 0)).toBe('')
  expect(firstFilePrompt(1, 1)).toBe('')
})

import { draftWidth, draftReady } from './creator-message.ts'

it('keeps chat and draft readable when dragging or restoring width', () => {
  expect(draftWidth(0)).toBe(32)
  expect(draftWidth(46)).toBe(46)
  expect(draftWidth(100)).toBe(60)
  expect(draftWidth(NaN)).toBe(40)
})

it('only enables creation for real field values within the API limits', () => {
  const valid = {
    name: 'Help',
    instructions: 'Help with orders',
    greetingText: 'Hi!'
  }
  expect(draftReady(valid)).toBe(true)
  expect(draftReady({ ...valid, name: '  ' })).toBe(false)
  expect(draftReady({ ...valid, greetingText: ' ' })).toBe(false)
  expect(draftReady({ ...valid, instructions: 'x'.repeat(20001) })).toBe(false)
})
