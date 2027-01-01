import { expect, it, vi } from 'vitest'
import { embedBatches } from './embed-batches.ts'

it('indexes 155 passages in order and retries only a transiently failed batch', async () => {
  const texts = Array.from({ length: 155 }, (_, i) => String(i))
  let failed = false
  const embed = vi.fn(async (batch: string[]) => {
    if (batch.length > 100) throw Error('too large')
    if (batch[0] !== '0' && !failed) {
      failed = true
      throw Error('OpenAI embedding error (503)')
    }
    return batch.map(x => [Number(x)])
  })
  const wait = vi.fn(async () => {})
  expect(await embedBatches(texts, embed, wait)).toEqual(
    texts.map(x => [Number(x)])
  )
  expect(wait).toHaveBeenCalledTimes(1)
  expect(embed.mock.calls.filter(([b]) => b[0] === '0')).toHaveLength(1)
})

it('bounds retries and fails closed on incomplete responses', async () => {
  const wait = vi.fn(async () => {})
  const embed = vi.fn().mockRejectedValue({ status: 429 })
  await expect(embedBatches(['a'], embed, wait)).rejects.toMatchObject({
    status: 429
  })
  expect(embed).toHaveBeenCalledTimes(3)
  await expect(
    embedBatches(['a', 'b'], async () => [[1]], wait)
  ).rejects.toThrow()
  const auth = vi
    .fn()
    .mockRejectedValue(new Error('OpenAI embedding error (401)'))
  await expect(embedBatches(['a'], auth, wait)).rejects.toThrow()
  expect(auth).toHaveBeenCalledTimes(1)
})
