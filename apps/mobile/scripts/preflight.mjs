import { readFileSync } from 'node:fs'
import { releaseConfig } from '../src/release.ts'

if (!process.env.EXPO_PUBLIC_SERVER_URL)
  throw new Error('Set EXPO_PUBLIC_SERVER_URL for the release server.')
const file = process.env.GOOGLE_SERVICES_JSON
const origin = releaseConfig(
  process.env,
  file ? JSON.parse(readFileSync(file, 'utf8')) : {}
)
console.log('Checking the unauthenticated mobile API at', origin)
const result = await fetch(origin + '/api/mobile/v1/workspaces', {
  redirect: 'error',
  signal: AbortSignal.timeout(10000)
})
if (result.status !== 401)
  throw new Error(
    'Expected HTTP 401 on workspace discovery. Received ' +
      result.status +
      '. Check the deployment before building.'
  )
console.log(
  'Public endpoint and local configuration checks passed. Verify credentials and perform device testing before submission.'
)
