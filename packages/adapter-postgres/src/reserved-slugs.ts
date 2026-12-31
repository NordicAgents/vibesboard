/**
 * Workspace slugs that collide with the app's own routes. A workspace with one
 * of these names would have public agent links that never resolve.
 */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  'admin',
  'agents',
  'api',
  'chat',
  'docs',
  'invite',
  'landing',
  'privacy-policy',
  'settings',
  'share',
  'sign-in',
  'sign-up',
  'terms-of-service',
  'whatsapp-inbox',
  'instagram-inbox',
  'mobile-access',
  'mobile-connect',
  'widget',
  'pricing',
  '_next',
  'public'
])
