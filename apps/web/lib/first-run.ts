/** Rules shared by the first-run screens, so they never disagree. */

export const MIN_NAME_LENGTH = 2
export const MIN_INSTRUCTIONS_LENGTH = 10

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
