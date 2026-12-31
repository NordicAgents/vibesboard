type Env = Record<string, string | undefined>
export type AuthMode = 'password' | 'otp'
type Provider = 'mailpit' | 'smtp' | 'resend' | 'none' | 'console'

/** Runtime only. Never return credentials to a browser or mobile client. */
export function authSettings(env: Env = process.env): {
  mode: AuthMode
  provider: Provider
} {
  const local = env.NODE_ENV === 'development' || env.NODE_ENV === 'test'
  const mode = resolveMode(env)
  const provider =
    env.EMAIL_PROVIDER || defaultProvider(env, local && mode === 'otp')
  switch (provider) {
    case 'mailpit':
    case 'console':
      if (!local)
        throw new Error('Development mail providers cannot run in production')
      break
    case 'none':
      if (mode === 'otp')
        throw new Error('OTP requires EMAIL_PROVIDER=smtp or resend')
      break
    case 'smtp':
      validateSmtp(env)
      break
    case 'resend':
      if (!env.RESEND_API_KEY)
        throw new Error('RESEND_API_KEY is not configured')
      break
    default:
      throw new Error('Invalid EMAIL_PROVIDER')
  }
  if (mode === 'otp' && !local && !env.NOTIFICATION_EMAIL_FROM)
    throw new Error('Set NOTIFICATION_EMAIL_FROM for OTP')
  return { mode, provider }
}

function defaultProvider(env: Env, localOtp: boolean): Provider {
  if (localOtp) return 'mailpit'
  if (env.RESEND_API_KEY) return 'resend'
  return env.SMTP_HOST ? 'smtp' : 'none'
}

function validateSmtp(env: Env) {
  const port = Number(env.SMTP_PORT || 587)
  if (
    !env.SMTP_HOST ||
    !!env.SMTP_USER !== !!env.SMTP_PASSWORD ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    throw new Error('Check SMTP_HOST, SMTP_PORT and SMTP credentials')
}

function resolveMode(env: Env): AuthMode {
  const mode =
    env.AUTH_MODE ||
    (env.NODE_ENV === 'development' || env.VIBESBOARD_MULTI_TENANT === 'true'
      ? 'otp'
      : 'password')
  if (mode !== 'otp' && mode !== 'password')
    throw new Error('Invalid AUTH_MODE')
  return mode
}
