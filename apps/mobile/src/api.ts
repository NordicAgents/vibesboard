export type Api = <T>(
  path: string,
  options?: RequestInit,
  format?: 'raw' | 'bytes'
) => Promise<T>
export type Workspace = {
  id: string
  name: string
  slug: string
  role: string
  isPersonal: boolean
}
export type Session = {
  server: string
  token: string
  user: { id: string; name?: string | null; email: string }
}
export type Target = {
  tenantId: string
  agentId: string
  conversationId: string
}
export type Transport = (url: string, init: RequestInit) => Promise<Response>

export function serverOrigin(value: string) {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw new Error('Enter a server URL such as https://www.vibesboard.com.')
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error(
      'Use an HTTPS server address without a path or credentials.'
    )
  return url.origin
}

export function validTarget(
  data: Record<string, unknown>,
  session: { user: { id: string }; server: string },
  workspaces: { id: string }[]
): Target | null {
  const { tenantId, agentId, conversationId } = data
  if (
    data.server !== session.server ||
    data.userId !== session.user.id ||
    typeof tenantId !== 'string' ||
    !workspaces.some(w => w.id === tenantId) ||
    typeof agentId !== 'string' ||
    typeof conversationId !== 'string' ||
    ![agentId, conversationId].every(v => /^[a-zA-Z0-9_-]{1,128}$/.test(v))
  )
    return null
  return { tenantId, agentId, conversationId }
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}
export function createApi(
  server: string,
  token: string,
  onExpired: () => void,
  transport: Transport
): Api {
  const origin = serverOrigin(server)
  return async <T>(
    path: string,
    options: RequestInit = {},
    format?: 'raw' | 'bytes'
  ) => {
    const url = new URL(path, origin)
    if (
      !path.startsWith('/api/') ||
      url.origin !== origin ||
      !url.pathname.startsWith('/api/') ||
      path.includes('\\')
    )
      throw new Error('Invalid API address.')
    const headers = new Headers(options.headers)
    if (token) headers.set('Authorization', 'Bearer ' + token)
    if (typeof options.body === 'string' && !headers.has('content-type'))
      headers.set('Content-Type', 'application/json')
    const controller = new AbortController()
    const cancel = () => controller.abort()
    if (options.signal?.aborted) cancel()
    options.signal?.addEventListener('abort', cancel)
    const binary = options.body instanceof ArrayBuffer || format === 'bytes'
    const timer = setTimeout(
      cancel,
      format === 'raw' || binary ? 120000 : 35000
    )
    try {
      const res = await transport(url.href, {
        ...options,
        headers,
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal
      })
      if (res.ok && format === 'bytes') {
        const size = Number(res.headers.get('content-length'))
        if (!Number.isSafeInteger(size) || size < 1 || size > 16_000_000) {
          controller.abort()
          throw new Error('Invalid attachment size.')
        }
        const bytes = new Uint8Array(await res.arrayBuffer())
        if (bytes.length !== size) throw new Error('Incomplete attachment.')
        return { type: res.headers.get('content-type') || '', bytes } as T
      }
      // Chat endpoints send their session headers before generating the reply.
      // Keep the timeout and caller cancellation active through the last chunk.
      const text = await res.text()
      if (res.ok && format === 'raw') {
        return new Response(text || null, {
          status: res.status,
          headers: res.headers
        }) as T
      }
      let value
      try {
        value = text ? JSON.parse(text) : undefined
      } catch {
        if (res.ok)
          throw new Error(
            'Unexpected reply. Check the Vibesboard server version.'
          )
      }
      if (!res.ok) {
        const calendarExpired =
          path.startsWith('/api/scheduling/connections/') &&
          value?.code === 'TOKEN_EXPIRED'
        if (res.status === 401 && token && !calendarExpired) onExpired()
        const detail = value?.message ?? value?.error ?? text
        throw new ApiError(
          res.status < 500 &&
            typeof detail === 'string' &&
            detail.length < 300 &&
            !detail.includes('<') &&
            detail
            ? detail
            : 'Request failed (' + res.status + '). Please try again.',
          res.status
        )
      }
      return value as T
    } finally {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', cancel)
    }
  }
}

export type Grant = {
  device_code: string
  interval: number
  expires_in: number
  user_code: string
}
export const clientId = 'vibesboard-mobile'
export async function pollLogin(
  grant: Omit<Grant, 'user_code'>,
  post: (payload: object) => Promise<{ access_token?: string; error?: string }>,
  sleep: (ms: number) => Promise<void>
) {
  const until = Date.now() + Math.min(grant.expires_in, 600) * 1000
  let interval = Math.max(1, grant.interval || 5)
  while (Date.now() < until) {
    await sleep(interval * 1000)
    if (Date.now() >= until) break
    const reply = await post({
      client_id: clientId,
      device_code: grant.device_code,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
    })
    if (reply.access_token) return reply.access_token
    if (reply.error === 'slow_down') interval += 5
    else if (reply.error !== 'authorization_pending')
      throw new Error('Sign-in was denied or expired. Please try again.')
  }
  throw new Error('Sign-in expired. Please try again.')
}
