import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runVoice, type VoiceOptions } from './flow.ts'

function scenario(phrases: string[]) {
  const events: string[] = []
  const abort = new AbortController()
  const options: VoiceOptions = {
    signal: abort.signal,
    draft: '',
    reply: 'Last answer',
    prepare: async () => {
      events.push('permission')
    },
    listen: async () => phrases.shift() ?? null,
    speak: async text => {
      events.push('read ' + text)
      return true
    },
    submit: async text => {
      events.push('sent ' + text)
      return { answer: 'OK' }
    },
    edit: text => events.push('draft ' + text),
    status: step => events.push(step)
  }
  return { options, events, abort }
}

test('dictation appends to an existing draft and never submits it', async () => {
  const { options, events } = scenario(['  world.  '])
  await runVoice('dictate', { ...options, draft: 'Hello  ' })
  assert.deepEqual(events, [
    'preparing',
    'permission',
    'listening',
    'draft Hello world.'
  ])
})

test('only hands-free mode cycles through listening, sending and playback', async () => {
  const { options, events } = scenario(['one', 'two', 'Stop listening.'])
  await runVoice('conversation', options)
  assert.deepEqual(events, [
    'preparing',
    'permission',
    'listening',
    'draft one',
    'sending',
    'sent one',
    'reading',
    'read OK',
    'listening',
    'draft two',
    'sending',
    'sent two',
    'reading',
    'read OK',
    'listening'
  ])
})

test('reading an answer does not request microphone access', async () => {
  const { options, events } = scenario([])
  await runVoice('read', options)
  assert.deepEqual(events, ['reading', 'read Last answer'])
})

test('voice stops after a completed or handed off conversation', async () => {
  const { options, events } = scenario(['one', 'two'])
  options.submit = async () => ({ answer: 'Goodbye', complete: true })
  await runVoice('conversation', options)
  assert.equal(events.at(-1), 'read Goodbye')
  assert.equal(events.filter(event => event === 'listening').length, 1)
})

test('cancellation during permission, recording, delivery or playback cannot restart the mic', async () => {
  for (const phase of ['prepare', 'listen', 'submit', 'speak']) {
    const { options, events, abort } = scenario(['one', 'two'])
    if (phase === 'prepare') options.prepare = async () => abort.abort()
    if (phase === 'listen')
      options.listen = async () => {
        abort.abort()
        return 'one'
      }
    if (phase === 'submit')
      options.submit = async () => {
        abort.abort()
        return { answer: 'late' }
      }
    if (phase === 'speak')
      options.speak = async () => {
        abort.abort()
        return true
      }
    await runVoice('conversation', options)
    assert.equal(
      events.filter(event => event === 'listening').length,
      phase === 'prepare' ? 0 : 1
    )
    assert(!events.includes('read late'))
    if (phase === 'listen') assert(!events.includes('sent one'))
  }
})

test('a denied permission, existing draft, or overly long transcript cannot send', async () => {
  const { options, events } = scenario(['x'.repeat(2001)])
  await assert.rejects(
    runVoice('conversation', {
      ...options,
      prepare: async () => {
        throw new Error('Denied')
      }
    }),
    /Denied/
  )
  await assert.rejects(
    runVoice('conversation', { ...options, draft: 'unsent' }),
    /draft/i
  )
  await assert.rejects(runVoice('conversation', options), /2,000/)
  assert(!events.some(e => e.startsWith('sent ') || e.startsWith('draft ')))
})

test('interrupted playback and blank recognition stop hands-free input', async () => {
  const { options, events } = scenario(['one', 'two'])
  options.speak = async () => false
  await runVoice('conversation', options)
  assert.equal(events.at(-1), 'reading')
  await assert.rejects(
    runVoice('conversation', scenario([' ']).options),
    /speech/i
  )
})

test('failed delivery preserves a reviewable draft without automatic retry', async () => {
  const { options, events } = scenario(['one', 'two'])
  options.submit = async () => {
    throw new Error('Network')
  }
  await assert.rejects(runVoice('conversation', options), /Network/)
  assert.deepEqual(events.slice(-2), ['draft one', 'sending'])
})
