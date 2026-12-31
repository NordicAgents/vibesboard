const APP_SECTIONS = new Set([
  'agents',
  'settings',
  'whatsapp-inbox',
  'instagram-inbox',
  'mobile-access',
  'mobile-connect'
])

/**
 * Turn a browser path into the screen it shows: `/agents/<uuid>` becomes
 * `/agents/:id`. Query strings are dropped, and anything outside the signed-in
 * app (public agents, invitation links) is not recorded at all.
 */
export function normaliseActivityPath(path: string): string | null {
  if (!path.startsWith('/')) return null
  const segments = path.split(/[?#]/)[0].split('/').filter(Boolean)
  if (!APP_SECTIONS.has(segments[0]) || segments.length > 6) return null
  return (
    '/' +
    segments
      .map(segment => (/^[a-z][a-z-]{0,30}$/.test(segment) ? segment : ':id'))
      .join('/')
  )
}
