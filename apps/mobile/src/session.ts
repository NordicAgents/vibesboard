import * as SecureStore from 'expo-secure-store'
import { fetch } from 'expo/fetch'
import { createApi, serverOrigin, type Session, type Transport } from './api'

export const transport: Transport = (url, options) => fetch(url, options)
const key = 'vibesboard.mobile.session'
export const clearSession = () => SecureStore.deleteItemAsync(key)
export async function restore() {
  const json = await SecureStore.getItemAsync(key)
  if (!json) return null
  const session = JSON.parse(json) as Session
  if (
    !session?.token ||
    !session.user?.id ||
    serverOrigin(session.server) !== session.server
  )
    throw new Error('Invalid local session')
  return session
}
export async function connect(server: string, token: string) {
  if (!token) throw new Error('Sign-in failed. Check your server version.')
  const api = createApi(server, token, () => {}, transport)
  const result = await api<Session | null>('/api/auth/get-session')
  if (!result?.user?.id) throw new Error('Your session is no longer active.')
  const { id, name, email } = result.user
  const session = { server, token, user: { id, name, email } }
  await SecureStore.setItemAsync(key, JSON.stringify(session), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY
  })
  return session
}

export async function updateLocalName(session:Session,name:string){
  const saved=await restore()
  if(!saved||saved.token!==session.token||saved.server!==session.server)return
  const updated={...session,user:{...session.user,name}}
  await SecureStore.setItemAsync(key,JSON.stringify(updated),{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY})
}
