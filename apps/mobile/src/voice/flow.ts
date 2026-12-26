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

// A stop during an already submitted turn lets the server response update the
// chat but must never play it or open the microphone again.
export async function runVoice(mode: VoiceMode, io: VoiceOptions) {
  const { signal } = io
  if (signal.aborted) return
  if (mode === 'read') {
    if (!io.reply) return
    io.status('reading')
    await io.speak(io.reply)
    return
  }
  if (mode === 'conversation' && io.draft.trim())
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
    if (
      mode === 'conversation' &&
      /^(stop listening|end voice chat)[.!?]*$/i.test(words)
    )
      return
    const text = [io.draft.trimEnd(), words].filter(Boolean).join(' ')
    if (text.length > 2000)
      throw new Error(
        'Use a shorter phrase. Each message can contain up to 2,000 characters.'
      )
    io.edit(text)
    if (mode === 'dictate' || signal.aborted) return
    io.status('sending')
    const { answer, complete } = await io.submit(text)
    if (signal.aborted || !answer.trim()) return
    io.status('reading')
    const played = await io.speak(answer)
    if (!played || complete) return
  }
}
