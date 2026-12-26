import test from 'node:test'
import assert from 'node:assert/strict'
import { releaseConfig } from './release.ts'

const env = {
  EXPO_PUBLIC_SERVER_URL: 'https://studio.example.org',
  EXPO_PUBLIC_EAS_PROJECT_ID: '12345678-1234-4234-8234-123456789abc'
}
const firebase = {
  client: [
    {
      client_info: {
        android_client_info: { package_name: 'com.vibesboard.mobile' }
      }
    }
  ]
}
test('release checks require an explicit deployment and matching Firebase client', () => {
  assert.throws(() => releaseConfig({}, firebase), /SERVER_URL/)
  assert.throws(
    () =>
      releaseConfig(
        { ...env, EXPO_PUBLIC_SERVER_URL: 'http://studio.test' },
        firebase
      ),
    /HTTPS/
  )
  assert.throws(
    () => releaseConfig({ ...env, EXPO_PUBLIC_EAS_PROJECT_ID: '' }, firebase),
    /PROJECT_ID/
  )
  assert.throws(() => releaseConfig(env, {}), /Firebase/)
  assert.equal(releaseConfig(env, firebase), 'https://studio.example.org')
})
