import type { Api } from '../api'
import { isAdmin, json } from '../management/model.ts'

export function registration(name: string, email: string, password: string) {
  if (!name.trim() || name.trim().length > 100)
    throw new Error('Enter your name.')
  if (!/^\S+@\S+\.\S+$/.test(email.trim()))
    throw new Error('Enter a valid email address.')
  if (password.length < 8 || password.length > 128)
    throw new Error('Choose a password between 8 and 128 characters.')
  return {
    name: name.trim(),
    email: email.trim(),
    password,
    callbackURL: '/sign-in'
  }
}
export function invitationToken(value: string, server: string) {
  const text = value.trim()
  const code = /^[A-Za-z0-9_-]{12,256}$/
  if (code.test(text)) return text
  try {
    const url = new URL(text)
    const token = url.pathname.split('/')[2] || ''
    if (
      !url.username &&
      !url.password &&
      url.origin === server &&
      code.test(token) &&
      url.pathname === '/invite/' + token
    )
      return token
  } catch {}
  throw new Error('Paste a Vibesboard invitation for this server.')
}
export function workspacePath(path: string, tenantId: string) {
  if (!tenantId || !path.startsWith('/api/') || /[?#]/.test(path))
    throw new Error('Select a workspace.')
  return path + '?tenant_id=' + encodeURIComponent(tenantId)
}
export type Channel = 'whatsapp' | 'instagram'
export type Service =
  | Channel
  | 'calendar'
  | 'sheets'
  | 'settings'
  | 'links'
  | 'models'
  | 'creator'
  | 'admin'
  | 'agents'
export function browserLink(
  server: string,
  service: Service,
  workspace: string,
  account: string
) {
  return (
    server +
    '/mobile-connect?' +
    new URLSearchParams({ service, workspace, account }).toString()
  )
}
export function channelPayload(
  channel: Channel,
  byoa: boolean,
  fields: Record<string, string>
) {
  const required = (key: string) => {
    const value = fields[key]?.trim()
    if (!value) throw new Error('Complete all required fields.')
    return value
  }
  const numeric = (key: string) => {
    const id = required(key)
    if (!/^\d+$/.test(id)) throw new Error('Meta IDs must contain digits only.')
    return id
  }
  return {
    [channel === 'whatsapp' ? 'wabaId' : 'pageId']: numeric('account'),
    accessToken: required('accessToken'),
    ...(byoa
      ? {
          metaAppId: numeric('metaAppId'),
          metaAppSecret: required('metaAppSecret'),
          webhookVerifyToken: required('webhookVerifyToken')
        }
      : {})
  }
}

export function connectionServices(role: string) {
  const services: [Service, string][] = [
    ['creator', 'Build with AI'],
    ['agents', 'Advanced agent settings']
  ]
  if (isAdmin(role))
    services.push(
      ['whatsapp', 'Connect WhatsApp'],
      ['instagram', 'Connect Instagram'],
      ['calendar', 'Connect Google Calendar'],
      ['sheets', 'Connect Google Sheets'],
      ['models', 'Model providers'],
      ['links', 'Agent links'],
      ['settings', 'Workspace settings and branding']
    )
  if (role === 'SUPER_ADMIN')
    services.push(['admin', 'Platform administration'])
  return services
}

export function connectChannel(
  api: Api,
  tenantId: string,
  channel: Channel,
  byoa: boolean,
  fields: Record<string, string>
) {
  const mode = byoa ? 'byoa' : 'api-key'
  return api(
    workspacePath('/api/' + channel + '-inbox/auth/' + mode, tenantId),
    json('POST', channelPayload(channel, byoa, fields))
  )
}
