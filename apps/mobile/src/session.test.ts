import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Substitute the two native boundaries, keeping the session and HTTP logic real.
const storage = new URL(
  'data:text/javascript,' +
    encodeURIComponent(`
  const items = new Map()
  export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 'device'
  export async function setItemAsync(key, value) { items.set(key, value) }
  export async function getItemAsync(key) { return items.get(key) ?? null }
  export async function deleteItemAsync(key) { items.delete(key) }
`)
)
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === 'expo-secure-store')
      return { shortCircuit: true, url: storage.href }
    if (name === 'expo/fetch')
      return {
        shortCircuit: true,
        url: 'data:text/javascript,export const fetch = (...args) => globalThis.fetch(...args)'
      }
    return next(name === './api' ? './api.ts' : name, context)
  }
})
const { connect, restore, clearSession, updateLocalName } =
  await import('./session.ts')
hooks.deregister()
const server = 'https://workspace.test'

test('sign in, restore after restart, rename, switch accounts and sign out', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, server + '/api/auth/get-session')
    const token = new Headers(init.headers).get('authorization')
    assert.ok(token === 'Bearer first' || token === 'Bearer second')
    const id = token === 'Bearer first' ? 'a' : 'b'
    return Response.json({
      user: { id, name: 'Alex', email: id + '@example.org', extra: 'omit' }
    })
  })
  assert.equal(await restore(), null)
  const first = await connect(server, 'first')
  assert.deepEqual(await restore(), {
    server,
    token: 'first',
    user: { id: 'a', name: 'Alex', email: 'a@example.org' }
  })
  await updateLocalName(first, 'Ada')
  assert.equal((await restore())?.user.name, 'Ada')
  const second = await connect(server, 'second')
  await updateLocalName(first, 'Late change')
  assert.deepEqual(await restore(), second)
  await clearSession()
  await updateLocalName(second, 'After logout')
  assert.equal(await restore(), null)
})

test('rejected or incomplete sign-in never saves a session', async (t) => {
  await clearSession()
  const request = t.mock.method(globalThis, 'fetch', async () =>
    Response.json(null)
  )
  await assert.rejects(connect(server, ''), /Sign-in failed/)
  assert.equal(request.mock.callCount(), 0)
  await assert.rejects(connect(server, 'invalid'), /no longer active/)
  assert.equal(await restore(), null)
})
