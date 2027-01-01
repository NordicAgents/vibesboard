import { corpus } from './corpus.ts'
import { bm25, fuseRanks } from './hybrid.ts'
import { searchAgentFileChunks } from '@vibesboard/ai/file-search'
import { fetchUrlContent } from '@vibesboard/ai/fetch-url-content'
import {
  type Retriever,
  type RetrieverConfig,
  type RetrieverResult
} from '../types.ts'

const MAX_CONTEXT_CHARS = 30_000

export class DirectRetriever implements Retriever {
  private config: RetrieverConfig
  constructor(config: RetrieverConfig) {
    this.config = config
  }

  async prepare(): Promise<void> {}

  async build(): Promise<RetrieverResult> {
    const { fileKeys, sourceUrls = [] } = this.config

    const urls = sourceUrls.slice(0, 5)
    const web = Promise.allSettled(urls.map(url => fetchUrlContent(url)))
    const fileLimit = MAX_CONTEXT_CHARS - urls.length * 1200
    const parts: string[] = []
    const sources: string[] = []
    let usedChars = 0
    let hasOverflow = false
    if (fileKeys.length) {
      const { direct, starts, passages, rank } = await corpus(this.config)
      for (const file of direct) {
        parts.push(`[File: ${file.fileName}]\n${file.text}`)
        sources.push(file.fileName)
        usedChars += file.text.length
      }
      hasOverflow = starts.size > 0
      const { tenantId, agentId, query } = this.config
      if (hasOverflow && !query?.trim()) {
        for (const index of starts.values()) {
          const first = passages[index]
          if (!first || usedChars >= fileLimit) break
          const preview = first.text.slice(0, fileLimit - usedChars)
          parts.push(`[File: ${first.fileName} (beginning only)]\n${preview}`)
          sources.push(first.fileName)
          usedChars += preview.length
        }
      }
      if (hasOverflow && query?.trim()) {
        const vector = searchAgentFileChunks({
          tenantId,
          agentId,
          query,
          limit: 32,
          fileKeys: [...starts.keys()]
        })
        const lexical = rank(query)
        const { matches } = await vector
        const semantic: number[] = []
        for (const hit of matches) {
          const start = starts.get(hit.fileKey)
          if (start === undefined) continue
          const id = start + hit.chunkIndex
          if (passages[id]?.key === hit.fileKey) semantic.push(id)
        }
        for (const id of fuseRanks(lexical, semantic).slice(0, 8)) {
          const hit = passages[id]
          const snippet = hit.text.slice(0, fileLimit - usedChars)
          if (!snippet) break
          parts.push(`[File: ${hit.fileName}]\n${snippet}`)
          if (!sources.includes(hit.fileName)) sources.push(hit.fileName)
          usedChars += snippet.length
        }
      }
    }

    // Keep room for each saved page. Truncate by relevance when the
    // combined inputs exceed the budget, instead of silently dropping a link.
    const pages = (await web).flatMap(r =>
      r.status === 'fulfilled' && !r.value.error && r.value.textContent
        ? [r.value]
        : []
    )
    for (const [index, page] of pages.entries()) {
      const budget = Math.floor(
        (MAX_CONTEXT_CHARS - usedChars) / (pages.length - index)
      )
      let content = page.textContent
      if (content.length > budget) {
        const excerpts: string[] = []
        for (let i = 0; i < content.length; i += budget - 120)
          excerpts.push(content.slice(i, i + budget))
        const best = bm25(excerpts)(this.config.query ?? '', 1)[0] ?? 0
        content = excerpts[best]
      }
      parts.push(
        `[Source: ${page.title || page.url}]\nURL: ${page.url}\n${content}`
      )
      sources.push(page.url)
      usedChars += content.length
    }

    return {
      contextText: parts.length > 0 ? parts.join('\n\n---\n\n') : '',
      tools: [],
      sources,
      hasOverflow
    }
  }

  async dispose(): Promise<void> {}
}
