import { it, expect, vi } from 'vitest'
import { bm25, fuseRanks } from './hybrid.ts'
import { RagRetriever } from './rag.ts'
const state = vi.hoisted(() => ({
  load: vi.fn(),
  version: 'v1',
  search: vi.fn()
}))
vi.mock('@vibesboard/ai/rag-store', () => ({
  knowledgeFiles: async () => [
    { fileKey: 'f', id: '1', status: 'indexed', updatedAt: state.version }
  ],
  indexedText: state.load
}))
vi.mock('@vibesboard/ai/file-search', () => ({
  readFullFileContent: () => {
    throw Error('unexpected storage read')
  },
  searchAgentFileChunks: state.search
}))
it('BM25 ranks a rare whole identifier above common terms and normalizes length', () => {
  const rank = bm25([
    'archive archive archive',
    'archive Item4200',
    'Item420',
    'Item420 archive ' + 'filler '.repeat(60)
  ])
  expect(rank('Item420')[0]).toBe(2)
  expect(rank('item420')).toEqual([2, 3])
  expect(rank('archive item420')[0]).toBe(2)
  expect(rank('missing')).toEqual([])
})
it('RRF combines positions and deduplicates results', () => {
  expect(fuseRanks([0, 2, 1], [1, 2, 3])).toEqual([1, 2, 0, 3])
  expect(fuseRanks([1, 2], [])).toEqual([1, 2])
})
it('shares a cold build, invalidates on update, isolates tenants and removes the tool', async () => {
  state.load.mockImplementation(
    async () => new Map([['f', 'archive '.repeat(3000) + 'branch450 X91']])
  )
  state.search.mockResolvedValue({ matches: [] })
  const run = (tenantId = 't') =>
    new RagRetriever({
      fileKeys: ['f'],
      agentId: 'a',
      tenantId,
      query: 'branch450'
    }).build()
  const [result] = await Promise.all([run(), run()])
  expect(result.contextText).toContain('X91')
  expect(result.tools).toEqual([])
  await run()
  expect(state.load).toHaveBeenCalledTimes(1)
  state.version = 'v2'
  await run()
  await run('other')
  expect(state.load).toHaveBeenCalledTimes(3)
})
