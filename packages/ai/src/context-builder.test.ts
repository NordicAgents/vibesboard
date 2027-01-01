import { expect, it, vi } from 'vitest'
import type { VibeAgent } from '@vibesboard/contracts'
import { createRetriever } from '@vibesboard/retrieval'
import { buildAgentContext } from './context-builder'

vi.mock('@vibesboard/adapter-s3', () => ({
  isPermittedAgentFileKey: () => true
}))
vi.mock('@vibesboard/retrieval', () => ({
  createRetriever: vi.fn(() => ({
    prepare: async () => {},
    build: async () => ({ tools: [] })
  }))
}))
vi.mock('./tools/index.ts', () => ({ buildToolKit: () => ({}) }))
vi.mock('./actions/registry.ts', () => ({ injectActionTools: async () => {} }))

it.each([
  ['rag', false, []],
  ['rag', true, ['doc']],
  ['direct', false, ['doc']]
] as const)(
  'respects %s file access with search enabled = %s',
  async (retrievalStrategy, enabled, expected) => {
    await buildAgentContext({
      retrievalStrategy,
      tools: enabled ? [{ type: 'builtin:file_search' }] : [],
      fileKeys: ['doc']
    } as unknown as VibeAgent)
    expect(createRetriever).toHaveBeenLastCalledWith(
      'direct',
      expect.objectContaining({ fileKeys: expected })
    )
  }
)
