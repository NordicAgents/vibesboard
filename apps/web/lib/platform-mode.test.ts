import { describe, expect, it } from 'vitest'

import {
  isLimitedWorkspace,
  isMultiTenant,
  keepsStandardLook
} from './platform-mode'

const platform = { VIBESBOARD_MULTI_TENANT: 'true' }

describe('isMultiTenant', () => {
  it('is off unless explicitly turned on', () => {
    expect(isMultiTenant({})).toBe(false)
    expect(isMultiTenant({ VIBESBOARD_MULTI_TENANT: 'false' })).toBe(false)
    expect(isMultiTenant(platform)).toBe(true)
  })
})

describe('isLimitedWorkspace', () => {
  it('limits personal workspaces on a multi-tenant platform', () => {
    expect(isLimitedWorkspace(true, platform)).toBe(true)
    expect(isLimitedWorkspace(false, platform)).toBe(false)
  })

  it('gives a self-hoster the full workspace', () => {
    expect(isLimitedWorkspace(true, {})).toBe(false)
  })
})

describe('keepsStandardLook', () => {
  it('keeps the standard colours until a self-hoster sets their own', () => {
    expect(keepsStandardLook(true, false, {})).toBe(true)
    expect(keepsStandardLook(true, true, {})).toBe(false)
  })

  it('never rebrands personal workspaces on a multi-tenant platform', () => {
    expect(keepsStandardLook(true, true, platform)).toBe(true)
  })

  it('leaves team workspaces as they were', () => {
    expect(keepsStandardLook(false, false, {})).toBe(false)
  })
})
