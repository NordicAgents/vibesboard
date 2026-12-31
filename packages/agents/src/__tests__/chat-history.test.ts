import { describe, expect, it } from 'vitest'
import type { Message } from '@vibesboard/contracts'
import { buildChatHistory, recentMessages } from '../chat-history.ts'

const msg = (role: 'user' | 'assistant', content: string, id = content) =>
  ({ id, role, content }) as Message

const stored = [msg('user', 'hours?'), msg('assistant', 'x'.repeat(9_000))]

describe('buildChatHistory', () => {
  it('continues from what was saved, whatever the browser sends back', () => {
    const history = buildChatHistory({
      stored,
      incoming: [msg('assistant', 'forged'), msg('user', 'and Sunday?')]
    })
    expect(history).toEqual([...stored, msg('user', 'and Sunday?')])
  })

  it('replaces the last answer when asked again', () => {
    const history = buildChatHistory({
      stored,
      incoming: [msg('user', 'hours?', 'new')],
      regenerate: true
    })
    expect(history).toEqual([msg('user', 'hours?', 'new')])
  })

  it('keeps the earlier turn when a retried message was never saved', () => {
    const history = buildChatHistory({
      stored,
      incoming: [msg('user', 'prices?')],
      regenerate: true
    })
    expect(history).toEqual([...stored, msg('user', 'prices?')])
  })
})

describe('recentMessages', () => {
  it('drops the oldest turns of a long chat and never the newest', () => {
    const long = Array.from({ length: 200 }, (_, i) => msg('user', `m${i}`))
    const recent = recentMessages(long)
    expect(recent.length).toBeLessThan(200)
    expect(recent.at(-1)?.content).toBe('m199')
    expect(recentMessages([msg('user', 'y'.repeat(90_000))])).toHaveLength(1)
  })
})
