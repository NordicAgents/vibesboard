import { indexedText, knowledgeFiles } from '@vibesboard/ai/rag-store'
import { readFullFileContent } from '@vibesboard/ai/file-search'
import { bm25 } from './hybrid.ts'
import type { RetrieverConfig } from '../types.ts'

const FILE_BUDGET = 18000
const MAX_CACHED_CHARS = 4_000_000
type Corpus = Awaited<ReturnType<typeof compile>>
const cache = new Map<string, { value: Corpus; expires: number }>()
const inflight = new Map<string, Promise<Corpus>>()
let chars = 0

async function compile(
  config: RetrieverConfig,
  rows: Awaited<ReturnType<typeof knowledgeFiles>>
) {
  const indexed = rows.filter(f => f.status === 'indexed')
  const texts = await indexedText(
    config.tenantId,
    config.agentId,
    indexed.map(f => f.id)
  )
  const files: { key: string; fileName: string; text: string }[] = []
  const pending: string[] = []
  for (const key of config.fileKeys) {
    const text = texts.get(key)
    if (text)
      files.push({
        key,
        fileName: (key.split('/').pop() || key).replace(/^\d+-/, ''),
        text
      })
    else pending.push(key)
  }
  // Fallback for uploads not yet indexed. Bound storage concurrency.
  for (let i = 0; i < pending.length; i += 4) {
    const batch = await Promise.allSettled(
      pending
        .slice(i, i + 4)
        .map(async key => ({ ...(await readFullFileContent(key)), key }))
    )
    for (const result of batch)
      if (result.status === 'fulfilled' && result.value.text)
        files.push(result.value)
  }
  files.sort((a, b) => a.text.length - b.text.length)
  const direct: typeof files = []
  const starts = new Map<string, number>()
  const passages: { fileName: string; key: string; text: string }[] = []
  let used = 0,
    size = 0
  for (const f of files) {
    size += f.text.length
    if (used + f.text.length <= FILE_BUDGET) {
      used += f.text.length
      direct.push(f)
    } else {
      starts.set(f.key, passages.length)
      for (let offset = 0; offset < f.text.length; offset += 1000) {
        passages.push({
          fileName: f.fileName,
          key: f.key,
          text: f.text.slice(offset, offset + 1200)
        })
      }
    }
  }
  return {
    direct,
    starts,
    passages,
    size,
    rank: bm25(passages.map(p => p.text)),
    complete: files.length === config.fileKeys.length
  }
}

export async function corpus(config: RetrieverConfig) {
  const { tenantId, agentId, fileKeys } = config
  const rows = await knowledgeFiles(tenantId, agentId, fileKeys)
  const key = JSON.stringify([
    tenantId,
    agentId,
    fileKeys,
    rows.map(r => [r.id, r.updatedAt, r.status])
  ])
  const existing = cache.get(key)
  if (existing) {
    cache.delete(key)
    if (existing.expires > Date.now()) {
      cache.set(key, existing)
      return existing.value
    }
    chars -= existing.value.size
  }
  const building = inflight.get(key)
  if (building) return building
  const promise = compile(config, rows)
  inflight.set(key, promise)
  try {
    const value = await promise
    if (
      rows.length === fileKeys.length &&
      value.complete &&
      value.size <= MAX_CACHED_CHARS
    ) {
      while (cache.size >= 128 || chars + value.size > MAX_CACHED_CHARS) {
        const first = cache.entries().next().value
        if (!first) break
        cache.delete(first[0])
        chars -= first[1].value.size
      }
      chars += value.size
      cache.set(key, { value, expires: Date.now() + 300000 })
    }
    return value
  } finally {
    inflight.delete(key)
  }
}
