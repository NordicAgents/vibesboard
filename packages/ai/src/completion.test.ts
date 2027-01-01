import { describe, expect, it } from 'vitest'

import {
  createCompletionTransformStream,
  stripCompletionMarkers
} from './completion.ts'

async function readStream(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let output = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) return output
    output += decoder.decode(value, { stream: true })
  }
}

describe('stripCompletionMarkers', () => {
  it('strips a model-emitted CHAT_COMPLETE marker with whitespace', () => {
    expect(
      stripCompletionMarkers(
        'Goodbye! <!--CHAT_COMPLETE:{"chatComplete":true,"reason":"info_complete"} -->'
      )
    ).toBe('Goodbye!')
  })

  it('holds and normalizes a model-emitted completion marker in a stream', async () => {
    const encoder = new TextEncoder()
    const input = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'Goodbye! <!--CHAT_COMPLETE:{"chatComplete":true,"reason":"info_complete"}'
          )
        )
        controller.enqueue(encoder.encode(' -->'))
        controller.close()
      }
    })

    const output = await readStream(
      input.pipeThrough(createCompletionTransformStream())
    )

    expect(output).toBe(
      'Goodbye! \n<!--CHAT_COMPLETE:{"chatComplete":true,"reason":"info_complete"}-->'
    )
  })
})

describe('quick suggestions', () => {
  const marker = '<!--SUGGESTIONS:{"suggestions":["Prices","Hours","Address"]}-->'
  const run = (options = 0) =>
    readStream(
      new Response(`Hi!\n${marker}`).body!.pipeThrough(
        createCompletionTransformStream(null, 0, undefined, options)
      )
    )

  it('reach a client that shows them as buttons', async () => {
    expect(await run(4)).toContain(marker)
  })

  it('stay out of every other channel', async () => {
    expect(await run()).not.toContain('SUGGESTIONS')
  })
})

it('passes only valid quick replies to enabled chats while keeping stored text clean', async () => {
  const marker = '<!-- SUGGESTIONS: {"suggestions":["Mint","Mint","Black","Green"]} -->'
  for (const limit of [0, 2]) {
    const { readable, writable } = createCompletionTransformStream(null, 0, undefined, limit)
    const result = readStream(readable)
    const writer = writable.getWriter()
    for (const char of 'Tea? '+marker) await writer.write(new TextEncoder().encode(char))
    await writer.close()
    const output = await result
    expect(stripCompletionMarkers(output)).toBe('Tea?')
    if (limit) expect(output).toContain('<!--SUGGESTIONS:{"suggestions":["Mint","Black"]}-->')
    else expect(output).not.toContain('SUGGESTIONS')
  }
})

it('preserves the space at the boundary of the held stream tail', async () => {
  const { readable, writable } = createCompletionTransformStream()
  const result = readStream(readable)
  const writer = writable.getWriter()
  const sentence = 'Welcome to Maple Studio! Could' + ' you please tell me your name?'
  for (const word of sentence.split(/(?= )/)) {
    await writer.write(new TextEncoder().encode(word))
  }
  await writer.close()
  expect(await result).toBe(sentence)
})

it('never exposes collector metadata to visitors even with split chunks', async () => {
  const { readable, writable } = createCompletionTransformStream()
  const result = readStream(readable)
  const writer = writable.getWriter()
  const content = 'Thanks! <!--ANSWERS:{"Day":"Monday","Name":"A long sample answer"}-->[COLLECTION_COMPLETE]'
  for (const char of content) await writer.write(new TextEncoder().encode(char))
  await writer.close()
  expect(await result).not.toContain('ANSWERS')
  expect(stripCompletionMarkers(content)).toBe('Thanks!')
})
