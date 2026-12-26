import {describe,it,expect} from 'vitest'
import {destination} from './destination'
describe('workspace handoff',()=>{
  it('rejects external URLs and arbitrary paths',()=>{
    for (const value of ['https://other.org','//other.org','__proto__','constructor','/admin','']) expect(destination(value)).toBeNull()
  })
  it('sends consent to the existing server flow',()=>{
    expect(destination('calendar')?.path).toBe('/api/scheduling/auth/google')
    expect(destination('sheets')?.path).toBe('/api/data/auth/google-sheets')
  })
})
