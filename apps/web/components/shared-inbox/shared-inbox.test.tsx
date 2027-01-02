// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import SharedInbox from './shared-inbox'

const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() })
)
vi.mock('react-hot-toast', () => ({ default: toast }))
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string
    children: ReactNode
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  )
}))

type Handler = () => unknown

const WA = '/api/tenants/t1/whatsapp-inbox/accounts'
const IG = '/api/tenants/t1/instagram-inbox/accounts'

const base = {
  unreadCount: 0,
  status: 'open',
  windowExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  createdAt: '2026-01-01T10:00:00.000Z',
  updatedAt: '2026-01-01T10:00:00.000Z'
}
const ana = {
  ...base,
  id: 'wa-row',
  accountId: 'wa1',
  contactPhone: '4670111',
  contactProfileName: 'Ana',
  lastMessageAt: '2026-01-01T10:00:00.000Z',
  lastMessagePreview: 'Where is my order?',
  unreadCount: 2
}
const bo = {
  ...base,
  id: 'ig-row',
  accountId: 'ig1',
  contactIgsid: '999',
  contactUsername: 'bo',
  lastMessageAt: '2026-01-02T10:00:00.000Z',
  lastMessagePreview: 'Thanks!'
}

function message(id: string, text: string) {
  return {
    id,
    text,
    type: 'text',
    direction: 'inbound',
    status: 'received',
    timestamp: '2026-01-01T10:00:00.000Z'
  }
}

let routes: Record<string, unknown> = {}
let fetchMock = vi.fn(respond)

/** A handler may return a promise, a value, or `{ fail: status }`. */
async function respond(url: string, init?: RequestInit) {
  const method = init?.method ?? 'GET'
  const route =
    routes[`${method} ${url}`] ?? (method === 'PATCH' ? { success: true } : [])
  const body = await (typeof route === 'function'
    ? (route as Handler)()
    : route)
  const fail = (body as { fail?: number } | null)?.fail
  return {
    ok: !fail,
    status: fail ?? 200,
    json: async () => (fail ? { error: 'Nope' } : body)
  }
}

function patches() {
  return fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'PATCH')
    .map(([url, init]) => [url, JSON.parse(String(init?.body))])
}

async function rows() {
  const list = await screen.findByRole('list', { name: 'Conversations' })
  return within(list).getAllByRole('button')
}

async function open(name: RegExp) {
  await rows()
  const list = screen.getByRole('list', { name: 'Conversations' })
  fireEvent.click(within(list).getByRole('button', { name }))
}

beforeEach(() => {
  routes = {
    [`GET ${WA}`]: [
      {
        id: 'wa1',
        businessName: 'Acme Support',
        displayPhoneNumber: '+46 70',
        status: 'active'
      },
      {
        id: 'wa-old',
        businessName: 'Old number',
        displayPhoneNumber: '+46 71',
        status: 'expired'
      }
    ],
    [`GET ${IG}`]: [
      {
        id: 'ig1',
        instagramUsername: 'acme',
        pageName: 'Acme',
        status: 'active',
        assignedAgentId: 'agent-1',
        agentAutoReply: true
      }
    ],
    [`GET ${WA}/wa1/conversations`]: [ana],
    [`GET ${WA}/wa-old/conversations`]: [],
    [`GET ${IG}/ig1/conversations`]: [bo],
    [`GET ${WA}/wa1/conversations/4670111`]: ana,
    [`GET ${IG}/ig1/conversations/999`]: bo,
    [`GET ${WA}/wa1/conversations/4670111/messages?limit=100`]: [
      message('m1', 'Hello from Ana')
    ],
    [`GET ${IG}/ig1/conversations/999/messages?limit=100`]: [
      message('m2', 'Hello from Bo')
    ],
    'GET /api/agents?tenant_id=t1&limit=100': {
      agents: [{ id: 'agent-1', name: 'Ava' }]
    }
  }
  fetchMock = vi.fn(respond)
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  toast.mockClear()
  toast.error.mockClear()
  toast.success.mockClear()
})

it('combines channels newest first and marks nothing as read', async () => {
  render(<SharedInbox tenantId="t1" whatsapp instagram />)

  const [first, second] = await rows()
  expect(first.textContent).toContain('@bo')
  expect(first.textContent).toContain('Instagram')
  expect(second.textContent).toContain('Ana')
  expect(second.textContent).toContain('WhatsApp')
  expect(screen.getByText('2 unread')).toBeTruthy()
  expect(screen.getByText('Waiting for you')).toBeTruthy()

  const urls = fetchMock.mock.calls.map(([url]) => url)
  expect(urls).toContain(`${WA}/wa-old/conversations`)
  expect(patches()).toEqual([])
})

it('only calls the APIs of enabled channels', async () => {
  render(<SharedInbox tenantId="t1" whatsapp instagram={false} />)

  expect(await rows()).toHaveLength(1)
  const urls = fetchMock.mock.calls.map(([url]) => url)
  expect(urls.some(url => url.includes('instagram-inbox'))).toBe(false)
})

it('starts on the requested channel', async () => {
  render(
    <SharedInbox tenantId="t1" whatsapp instagram initialChannel="instagram" />
  )

  const visible = await rows()
  expect(visible).toHaveLength(1)
  expect(visible[0].textContent).toContain('@bo')
})

it('opens a thread, marks it read and returns to the list', async () => {
  render(<SharedInbox tenantId="t1" whatsapp instagram />)
  await open(/Ana/)

  expect(await screen.findByText('Hello from Ana')).toBeTruthy()
  expect(screen.getByPlaceholderText('Type a message...')).toBeTruthy()
  expect(screen.getByText('Manual replies')).toBeTruthy()
  expect(patches()).toEqual([
    [`${WA}/wa1/conversations/4670111`, { markAsRead: true }]
  ])

  fireEvent.click(screen.getByRole('button', { name: 'Back to conversations' }))
  expect(screen.queryByText('Hello from Ana')).toBeNull()
})

it('shows the account agent and where to manage it', async () => {
  render(<SharedInbox tenantId="t1" whatsapp instagram />)
  await open(/@bo/)

  expect(await screen.findByText('Ava replies automatically')).toBeTruthy()
  expect(
    screen.getByRole('link', { name: 'Manage' }).getAttribute('href')
  ).toBe('/channels')
  expect(await screen.findByText('Pause Agent')).toBeTruthy()
  // Nothing was unread, so there is nothing to mark.
  expect(patches()).toEqual([])
})

it('ignores a slow thread after another conversation is opened', async () => {
  let finish: (value: unknown) => void = () => {}
  routes[`GET ${WA}/wa1/conversations/4670111/messages?limit=100`] = () =>
    new Promise(resolve => {
      finish = resolve
    })
  render(<SharedInbox tenantId="t1" whatsapp instagram />)

  await open(/Ana/)
  await open(/@bo/)
  expect(await screen.findByText('Hello from Bo')).toBeTruthy()

  finish([message('m1', 'Hello from Ana')])
  await new Promise(resolve => setTimeout(resolve, 0))

  expect(screen.getByText('Hello from Bo')).toBeTruthy()
  expect(screen.queryByText('Hello from Ana')).toBeNull()
})

it('does not carry a draft into another conversation', async () => {
  render(<SharedInbox tenantId="t1" whatsapp instagram />)
  await open(/Ana/)
  fireEvent.change(await screen.findByPlaceholderText('Type a message...'), {
    target: { value: 'Private to Ana' }
  })

  await open(/@bo/)
  await screen.findByText('Hello from Bo')

  expect(
    screen.getByPlaceholderText<HTMLTextAreaElement>('Type a message...').value
  ).toBe('')
})

it('resolves a conversation and keeps it open', async () => {
  routes[`PATCH ${IG}/ig1/conversations/999`] = () => {
    routes[`GET ${IG}/ig1/conversations/999`] = { ...bo, status: 'resolved' }
    return { success: true }
  }
  render(<SharedInbox tenantId="t1" whatsapp instagram />)
  await open(/@bo/)
  fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }))

  expect(await screen.findByRole('button', { name: 'Reopen' })).toBeTruthy()
  expect(patches()).toEqual([
    [`${IG}/ig1/conversations/999`, { status: 'resolved' }]
  ])
  expect(screen.getByText('Hello from Bo')).toBeTruthy()
})

it('reports a failed status change', async () => {
  routes[`PATCH ${IG}/ig1/conversations/999`] = { fail: 400 }
  render(<SharedInbox tenantId="t1" whatsapp instagram />)
  await open(/@bo/)
  fireEvent.click(await screen.findByRole('button', { name: 'Resolve' }))

  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Nope'))
  expect(screen.getByRole('button', { name: 'Resolve' })).toBeTruthy()
})

it('requests the chosen status for every account', async () => {
  render(<SharedInbox tenantId="t1" whatsapp instagram />)
  await rows()
  routes[`GET ${WA}/wa1/conversations?status=resolved`] = [
    { ...ana, contactProfileName: 'Resolved Rita', status: 'resolved' }
  ]
  fireEvent.click(screen.getByRole('button', { name: 'Resolved' }))

  await waitFor(async () => {
    const visible = await rows()
    expect(visible).toHaveLength(1)
    expect(visible[0].textContent).toContain('Resolved Rita')
  })
})

it('keeps the working channel when the other one fails, then retries', async () => {
  routes[`GET ${WA}`] = { fail: 500 }
  render(<SharedInbox tenantId="t1" whatsapp instagram />)

  expect(await rows()).toHaveLength(1)
  const alert = screen.getByRole('alert')
  expect(alert.textContent).toContain('WhatsApp')

  routes[`GET ${WA}`] = [
    {
      id: 'wa1',
      businessName: 'Acme Support',
      displayPhoneNumber: '+46 70',
      status: 'active'
    }
  ]
  fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }))

  await waitFor(async () => expect(await rows()).toHaveLength(2))
  expect(screen.queryByRole('alert')).toBeNull()
})

it('shows a failed thread instead of an empty conversation', async () => {
  const path = `GET ${IG}/ig1/conversations/999/messages?limit=100`
  const messages = routes[path]
  routes[path] = { fail: 500 }
  render(<SharedInbox tenantId="t1" whatsapp instagram />)
  await open(/@bo/)

  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toContain('Messages could not be loaded')
  expect(screen.queryByPlaceholderText('Type a message...')).toBeNull()

  routes[path] = messages
  fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('Hello from Bo')).toBeTruthy()
})

it('points to Channels when no account is active', async () => {
  routes[`GET ${WA}`] = []
  routes[`GET ${IG}`] = []
  render(<SharedInbox tenantId="t1" whatsapp instagram />)

  const link = await screen.findByRole('link', { name: 'Connect a channel' })
  expect(link.getAttribute('href')).toBe('/channels')
})

it('keeps expired account history readable but prevents sending', async () => {
  routes[`GET ${WA}`] = [
    {
      id: 'wa1',
      businessName: 'Acme',
      displayPhoneNumber: '+46 70',
      status: 'expired'
    }
  ]
  render(<SharedInbox tenantId="t1" whatsapp instagram={false} />)
  await open(/Ana/)
  expect(await screen.findByText('Hello from Ana')).toBeTruthy()
  expect(screen.queryByPlaceholderText('Type a message...')).toBeNull()
  expect(screen.getByText('Reconnect to reply')).toBeTruthy()
})
it('shows which WhatsApp number will reply', async () => {
  render(<SharedInbox tenantId="t1" whatsapp instagram={false} />)
  expect((await rows())[0].textContent).toContain('+46 70')
})
it('displays the responsive channel before all other requests settle', async () => {
  routes[`GET ${IG}/ig1/conversations`] = () => new Promise(() => {})
  render(<SharedInbox tenantId="t1" whatsapp instagram />)
  expect((await rows())[0].textContent).toContain('Ana')
})
