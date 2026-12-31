import { describe, expect, it } from 'vitest'
import { authSettings } from '../mode.ts'
describe('sign-in configuration', () => {
  it('uses a local inbox in development and password provisioning on an offline server', () => {
    expect(authSettings({ NODE_ENV: 'development' })).toMatchObject({
      mode: 'otp',
      provider: 'mailpit'
    })
    expect(authSettings({ NODE_ENV: 'production' })).toMatchObject({
      mode: 'password',
      provider: 'none'
    })
  })
  it('fails closed on missing delivery, invalid modes and insecure production providers', () => {
    for (const settings of [
      { AUTH_MODE: 'unknown' },
      { AUTH_MODE: 'otp' },
      { EMAIL_PROVIDER: 'mailpit' },
      { EMAIL_PROVIDER: 'console' },
      { EMAIL_PROVIDER: 'smtp' },
      { EMAIL_PROVIDER: 'resend' }
    ]) {
      expect(() =>
        authSettings({ NODE_ENV: 'production', ...settings })
      ).toThrow()
    }
  })
  it('supports either provider without exposing credentials', () => {
    for (const provider of ['smtp', 'resend']) {
      const settings = authSettings({
        NODE_ENV: 'production',
        AUTH_MODE: 'otp',
        EMAIL_PROVIDER: provider,
        SMTP_HOST: 'mail.example.org',
        RESEND_API_KEY: 'private',
        NOTIFICATION_EMAIL_FROM: 'hello@example.org'
      })
      expect(settings).toEqual({ mode: 'otp', provider })
    }
  })
})
