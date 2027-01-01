import { useEffect, useState } from 'react'

type Page<T> = { items: T[]; total: number; offset: number }

export function useDirectoryPage<T>(url: string | null, body?: string) {
  const [revision, setRevision] = useState(0)
  const key = JSON.stringify([url, body, revision])
  const [result, setResult] = useState<{ key: string; data?: Page<T> }>()
  useEffect(() => {
    if (!url) {
      setResult(undefined)
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(url, {
          signal,
          cache: 'no-store',
          ...(body
            ? {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body
              }
            : {})
        })
        if (!res.ok) throw Error('Page unavailable')
        const data = await res.json()
        if (!signal.aborted) setResult({ key, data })
      } catch {
        if (!signal.aborted) setResult({ key })
      }
    }, 180)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [url, body, key])
  const loading = !!url && result?.key !== key
  return {
    data: result?.key === key ? result.data : undefined,
    loading,
    failed: !!url && !loading && !result?.data,
    refresh: () => setRevision(r => r + 1)
  }
}
