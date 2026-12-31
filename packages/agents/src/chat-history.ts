import { type Message } from '@vibesboard/contracts'

/** Longest single message a person may send. */
export const MAX_CHAT_MESSAGE_LENGTH = 4_000

/** How much of a long conversation is sent to the model. */
const MODEL_HISTORY_MESSAGES = 60
const MODEL_HISTORY_CHARACTERS = 60_000

// Set by the chat page on messages it sends for the visitor ("Hi" to make a
// form start asking, "Continue" after a transfer). Nobody typed them.
const AUTO_START_PREFIX = '__auto_start__'
const HANDOFF_CONTINUE_PREFIX = '__handoff_continue__'

export function isAutomaticMessage(message: { id?: string }): boolean {
  return Boolean(
    message.id?.startsWith(AUTO_START_PREFIX) ||
      message.id?.startsWith(HANDOFF_CONTINUE_PREFIX)
  )
}

interface BuildChatHistoryArgs {
  /** What the server has saved for this conversation. */
  stored: Message[]
  /** What the browser sent. Only used beyond the newest message on turn one. */
  incoming: Message[]
  /** The visitor asked for the last answer again. */
  regenerate?: boolean
}

/**
 * Work out the conversation from what the server saved plus the newest message.
 * The browser's own copy is not trusted to be complete: relying on it meant a
 * long answer or a long chat could no longer be sent back.
 */
export function buildChatHistory({
  stored,
  incoming,
  regenerate = false
}: BuildChatHistoryArgs): Message[] {
  const newest = incoming.at(-1)
  if (!newest || newest.role !== 'user') return stored
  if (!stored.length) return incoming

  if (!regenerate) return [...stored, newest]

  // Asking again replaces the last answer, if that question was ever saved. A
  // turn that failed before it was saved is simply added.
  const lastUser = stored.findLastIndex(message => message.role === 'user')
  if (isAutomaticMessage(newest)) {
    const kept =
      stored.at(-1)?.role === 'assistant' ? stored.slice(0, -1) : stored
    return [...kept, newest]
  }
  if (lastUser >= 0 && stored[lastUser].content === newest.content) {
    return [...stored.slice(0, lastUser), newest]
  }
  return [...stored, newest]
}

/** The most recent part of a conversation, always including the last message. */
export function recentMessages(messages: Message[]): Message[] {
  const recent: Message[] = []
  let characters = 0
  for (const message of messages.slice(-MODEL_HISTORY_MESSAGES).reverse()) {
    characters += message.content.length
    if (recent.length && characters > MODEL_HISTORY_CHARACTERS) break
    recent.unshift(message)
  }
  return recent
}
