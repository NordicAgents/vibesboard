import { describe, expect, it } from 'vitest'
import { readVisitorToken, signVisitorToken } from './visitor-token'

const visitor = '00000000-0000-4000-8000-000000000001'
const other = '00000000-0000-4000-8000-000000000002'

describe('visitor token', () => {
  it('round-trips the visitor it was made for', () => {
    expect(readVisitorToken(signVisitorToken(visitor, 'a'), 'a')).toBe(visitor)
  })

  it('cannot be edited to name another visitor', () => {
    const token = signVisitorToken(visitor, 'a')
    expect(readVisitorToken(token, 'b')).toBeNull()
    expect(readVisitorToken(token.replace(visitor, other), 'a')).toBeNull()
  })

  it('expires, and rejects anything malformed', () => {
    const token = signVisitorToken(visitor, 'a', 0)
    expect(readVisitorToken(token, 'a')).toBeNull()
    for (const bad of [null, '', visitor, `${visitor}.1.x`, `${token}.x`]) {
      expect(readVisitorToken(bad, 'a')).toBeNull()
    }
  })
})
