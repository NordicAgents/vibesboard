// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useTenantFeatures } from '@/hooks/use-tenant-features'
it('waits for the selected workspace before showing disabled connection methods', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          features: [{ name: 'INSTAGRAM_INBOX_OAUTH', isEnabled: true }]
        })
      })
      .mockReturnValue(new Promise(() => {}))
  )
  try {
    const { result, rerender, unmount } = renderHook(
      (id: string | null) => useTenantFeatures(id),
      { initialProps: null as string | null }
    )
    rerender('first')
    expect(result.current.loading).toBe(true)
    await waitFor(() =>
      expect(result.current.isEnabled('INSTAGRAM_INBOX_OAUTH')).toBe(true)
    )
    rerender('second')
    expect(result.current.loading).toBe(true)
    expect(result.current.isEnabled('INSTAGRAM_INBOX_OAUTH')).toBe(false)
    unmount()
  } finally {
    vi.unstubAllGlobals()
  }
})
