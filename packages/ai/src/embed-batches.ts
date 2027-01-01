// Keep requests below Gemini's 100-input cap and limit concurrent work
// for providers that fan out a batch into individual requests.
const BATCH_SIZE = 48

function transient(error: unknown) {
  const err = error as { status?: number; message?: string; name?: string }
  const message = err?.message ?? ''
  const status = err?.status ?? Number(message.match(/\((\d{3})\)/)?.[1])
  return (
    [408, 429, 500, 502, 503, 504].includes(status) ||
    err?.name === 'TimeoutError' ||
    /fetch failed|ECONNRESET|ETIMEDOUT/i.test(message)
  )
}

export async function embedBatches(
  chunks: string[],
  embed: (texts: string[]) => Promise<number[][]>,
  wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
) {
  const vectors: number[][] = []
  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const batch = chunks.slice(i, i + BATCH_SIZE)
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await embed(batch)
        const width = vectors[0]?.length ?? result[0]?.length
        if (
          !width ||
          result.length !== batch.length ||
          result.some(v => v.length !== width || !v.every(Number.isFinite))
        ) {
          throw new Error('Invalid embedding batch')
        }
        vectors.push(...result)
        break
      } catch (error) {
        if (attempt >= 2 || !transient(error)) throw error
        await wait(1000 * 2 ** attempt + Math.random() * 250)
      }
    }
  }
  return vectors
}
