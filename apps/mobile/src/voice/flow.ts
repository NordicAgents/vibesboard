export type VoiceMode = 'dictate' | 'read' | 'conversation'
export type Step = 'preparing' | 'listening' | 'sending' | 'reading'
export type Submit = (
  text: string
) => Promise<{ answer: string; complete?: boolean }>
export interface VoiceOptions {
  signal: AbortSignal
  draft: string
  reply?: string
  prepare: () => Promise<void>
  listen: () => Promise<string | null>
  speak: (text: string) => Promise<boolean>
  edit: (text: string) => void
  status: (step: Step) => void
  submit: Submit
}

const endsChat = (words: string) =>
  /^(stop listening|end voice chat)[.!?]*$/i.test(words)

async function readReply(io: VoiceOptions) {
  if (!io.reply) return
  io.status('reading')
  await io.speak(io.reply)
}

function compose(draft: string, words: string) {
  const text = [draft.trimEnd(), words].filter(Boolean).join(' ')
  if (text.length > 2000)
    throw new Error(
      'Use a shorter phrase. Each message can contain up to 2,000 characters.'
    )
  return text
}

// Resolves to whether hands-free mode should listen again.
async function exchange(io: VoiceOptions, text: string) {
  io.status('sending')
  const { answer, complete } = await io.submit(text)
  if (io.signal.aborted || !answer.trim()) return false
  io.status('reading')
  const played = await io.speak(answer)
  return played && !complete
}

// A stop during an already submitted turn lets the server response update the
// chat but must never play it or open the microphone again.
export async function runVoice(mode: VoiceMode, io: VoiceOptions) {
  const { signal } = io
  if (signal.aborted) return
  if (mode === 'read') return readReply(io)
  const handsFree = mode === 'conversation'
  if (handsFree && io.draft.trim())
    throw new Error('Send or clear your draft first.')
  io.status('preparing')
  await io.prepare()
  while (!signal.aborted) {
    io.status('listening')
    const heard = await io.listen()
    if (signal.aborted || heard === null) return
    const words = heard.trim()
    if (!words)
      throw new Error('No speech detected. Try again or type your message.')
    if (handsFree && endsChat(words)) return
    const text = compose(io.draft, words)
    io.edit(text)
    if (!handsFree || signal.aborted) return
    if (!(await exchange(io, text))) return
  }
}
