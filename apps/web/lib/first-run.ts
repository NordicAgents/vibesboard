/** Rules shared by the first-run screens, so they never disagree. */

export const MIN_NAME_LENGTH = 2
export const MIN_INSTRUCTIONS_LENGTH = 10

type Env = Record<string, string | undefined>

/** Mirrors the condition Better Auth uses to register the Google provider. */
export function isGoogleSignInEnabled(env: Env): boolean {
  return Boolean(env.AUTH_GOOGLE_ID && env.AUTH_GOOGLE_SECRET)
}

export function isEmailDeliveryConfigured(env: Env): boolean {
  return Boolean(env.RESEND_API_KEY)
}

export function isAgentDraftReady(draft: {
  name?: string
  instructions?: string
  greetingText?: string
}): boolean {
  return (
    (draft.name?.length ?? 0) >= MIN_NAME_LENGTH &&
    (draft.instructions?.length ?? 0) >= MIN_INSTRUCTIONS_LENGTH &&
    (draft.greetingText?.length ?? 0) > 0
  )
}
