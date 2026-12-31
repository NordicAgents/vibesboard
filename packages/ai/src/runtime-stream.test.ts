import { describe, expect, it, vi } from 'vitest'
import { requireFirstChunk, textOrThrow } from './runtime.ts'

const streamOf = (...chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(new TextEncoder().encode(c))
      controller.close()
    }
  })

async function* parts(...items: Array<Record<string, unknown>>) {
  yield* items as Array<{ type: string }>
}

describe('requireFirstChunk', () => {
  it('passes a reply through unchanged', async () => {
    const stream = await requireFirstChunk(streamOf('', 'Hel', 'lo'))
    expect(await new Response(stream).text()).toBe('Hello')
  })

  it('fails on an empty reply instead of answering with nothing', async () => {
    await expect(requireFirstChunk(streamOf())).rejects.toThrow(/empty reply/)
  })
})

describe('textOrThrow', () => {
  it('raises the provider error that textStream would have hidden', async () => {
    const dispose = vi.fn()
    const stream = textOrThrow(
      parts({ type: 'error', error: new Error('bad key') }),
      dispose
    )
    await expect(stream.next()).rejects.toThrow('bad key')
    expect(dispose).toHaveBeenCalled()
  })

  it('yields only text', async () => {
    const out: string[] = []
    for await (const t of textOrThrow(
      parts({ type: 'start' }, { type: 'text-delta', text: 'a' })
    ))
      out.push(t)
    expect(out).toEqual(['a'])
  })
})
