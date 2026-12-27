import { serverOrigin } from './api.ts'

interface Firebase {
  client?: Array<{
    client_info?: { android_client_info?: { package_name?: string } }
  }>
}
export function releaseConfig(
  env: Record<string, string | undefined>,
  firebase: Firebase
) {
  if (!env.EXPO_PUBLIC_SERVER_URL)
    throw new Error('Specify EXPO_PUBLIC_SERVER_URL for this build.')
  const server = serverOrigin(env.EXPO_PUBLIC_SERVER_URL)
  if (
    !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(
      env.EXPO_PUBLIC_EAS_PROJECT_ID || ''
    )
  )
    throw new Error('Set EXPO_PUBLIC_EAS_PROJECT_ID to the project UUID.')
  if (
    !firebase.client?.some(
      c =>
        c.client_info?.android_client_info?.package_name ===
        'com.vibesboard.mobile'
    )
  )
    throw new Error(
      'Set GOOGLE_SERVICES_JSON to the Firebase config file for com.vibesboard.mobile.'
    )
  return server
}
