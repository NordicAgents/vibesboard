import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readMode, credentials } from './auth-mode.ts'
test('mobile follows the selected server and never sends passwords in code mode', () => {
  assert.throws(() => readMode({ mode: 'unknown' }))
  assert.throws(() => readMode({ mode: 'otp', emailDelivery: false }))
  assert.deepEqual(credentials('otp', ' A@example.org ', '012345'), {
    email: 'a@example.org',
    otp: '012345'
  })
  assert.deepEqual(credentials('password', 'A@example.org', ' abc '), {
    email: 'a@example.org',
    password: ' abc '
  })
  assert.throws(() => credentials('otp', 'A@example.org', 'password'))
})
