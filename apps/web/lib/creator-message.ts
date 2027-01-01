export function visibleReply(text: string) {
  return text
    .replace(/~~~agent(?:update|created)\b[\s\S]*?(?:~~~|$)/g, '')
    .replace(/~{1,3}[a-z]*$/i, suffix =>
      ['~~~agentupdate', '~~~agentcreated'].some(tag => tag.startsWith(suffix))
        ? ''
        : suffix
    )
    .trim()
}

export function firstFilePrompt(messages: number, files: number) {
  return messages === 0 && files > 0
    ? 'Draft a Q&A assistant that answers from my uploaded files and says when information is missing.'
    : ''
}

export function draftWidth(percent: number) {
  return Number.isFinite(percent) ? Math.min(60, Math.max(32, percent)) : 40
}

export function draftReady(fields: {
  name?: string
  instructions?: string
  greetingText?: string
}) {
  const { name = '', instructions = '', greetingText = '' } = fields
  return (
    name.trim().length >= 2 &&
    name.length <= 120 &&
    instructions.trim().length >= 10 &&
    instructions.length <= 20000 &&
    greetingText.trim().length > 0
  )
}
