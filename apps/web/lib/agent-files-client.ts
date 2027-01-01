interface FilesResponse {
  files?: Array<{ fileKey?: unknown }>
  error?: unknown
}

async function responseError(response: Response, fallback: string) {
  const payload = (await response.json().catch(() => ({}))) as FilesResponse
  return typeof payload.error === 'string' ? payload.error : fallback
}

export async function fetchAgentFileKeys(agentId: string): Promise<string[]> {
  const response = await fetch(`/api/agents/${agentId}/files?limit=1000`)
  if (!response.ok) {
    throw new Error(await responseError(response, 'Failed to load files'))
  }

  const payload = (await response.json()) as FilesResponse
  return Array.from(
    new Set(
      (payload.files ?? [])
        .map(file => file.fileKey)
        .filter(
          (key): key is string => typeof key === 'string' && key.length > 0
        )
    )
  )
}

export async function deleteAgentFile(
  agentId: string,
  fileKey: string
): Promise<void> {
  const response = await fetch(`/api/agents/${agentId}/files/delete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileKey })
  })
  if (!response.ok) {
    throw new Error(await responseError(response, 'Failed to delete file'))
  }
}

// Provider retries happen within the server. Retry only interrupted HTTP
// requests here. A completed 422 response must keep its per-file reason.
export async function indexAgentFile(
  agentId: string,
  file: {
    fileKey: string
    fileName?: string
    mimeType?: string
    fileSize?: number
  },
  onRetry: () => void
) {
  for (let attempt = 0; ; attempt++) {
    let response: Response | undefined
    try {
      response = await fetch(`/api/agents/${agentId}/files/ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(file)
      })
    } catch {
      if (attempt >= 2) throw new Error('Connection interrupted. Please retry.')
    }
    if (response?.ok) return
    if (
      response &&
      (attempt >= 2 ||
        ![408, 429, 500, 502, 503, 504].includes(response.status))
    ) {
      throw new Error(await responseError(response, 'Could not index file'))
    }
    onRetry()
    await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** attempt))
  }
}
