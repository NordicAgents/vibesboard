const invalid =
  'Check the code on your phone. It may have expired or already been used.'

function normalize(value: string) {
  return value.replace(/[\s-]/g, '').toUpperCase()
}

// GET claims the request for this signed-in browser. Never call it from a
// page load or query parameter. It must follow manual entry of the phone code.
export async function checkDevice(
  input: string,
  transport: typeof fetch = fetch
) {
  const userCode = normalize(input)
  if (!/^[A-Z0-9]{8}$/.test(userCode)) {
    throw new Error('Enter the eight letters and numbers shown in the app.')
  }
  const response = await transport('/api/auth/device?user_code=' + userCode, {
    cache: 'no-store',
    credentials: 'same-origin'
  })
  if (!response.ok) throw new Error(invalid)
  const details = await response.json()
  if (
    details?.client_id !== 'vibesboard-mobile' ||
    details.scope ||
    (details.status && details.status !== 'pending') ||
    typeof details.user_code !== 'string' ||
    normalize(details.user_code) !== userCode
  ) {
    throw new Error(invalid)
  }
  return userCode
}

export async function decideDevice(
  userCode: string,
  decision: 'approve' | 'deny',
  transport: typeof fetch = fetch
) {
  const response = await transport('/api/auth/device/' + decision, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userCode })
  })
  if (!response.ok) throw new Error(invalid)
}
