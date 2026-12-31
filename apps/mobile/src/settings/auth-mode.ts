export type AuthSettings = { mode: 'otp' | 'password'; emailDelivery: boolean }

export function readMode(value: unknown): AuthSettings {
  if (
    value &&
    typeof value === 'object' &&
    'mode' in value &&
    'emailDelivery' in value &&
    typeof value.emailDelivery === 'boolean' &&
    (value.mode === 'password' || (value.mode === 'otp' && value.emailDelivery))
  ) {
    return { mode: value.mode, emailDelivery: value.emailDelivery }
  }
  throw new Error('Invalid sign-in configuration.')
}

export function credentials(
  mode: AuthSettings['mode'],
  address: string,
  secret: string
) {
  const email = address.trim().toLowerCase()
  if (mode === 'password') return { email, password: secret }
  if (!/^\d{6}$/.test(secret)) throw new Error('Enter the six-digit code.')
  return { email, otp: secret }
}
