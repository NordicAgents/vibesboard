import { expect, it, vi } from 'vitest'
import { summarizeConversation } from './summarize.ts'
import { chatCompletion } from '@vibesboard/adapter-openai'

vi.mock('@vibesboard/adapter-openai', () => ({
  chatCompletion: vi.fn(async () => ({ choices: [{ message: { content: 'Appointment booked' } }] })),
  isResponsesModel: () => false,
  OPENAI_CHAT_MODEL: 'gemini'
}))

it('submits the transcript as user input even when the assistant spoke last', async () => {
  vi.stubEnv('OPENAI_API_KEY', 'test')
  try {
    await summarizeConversation([{ id: '1', role: 'assistant', content: 'Booked.' }])
    const last = vi.mocked(chatCompletion).mock.calls[0][0].messages.at(-1)
    expect(last?.role).toBe('user')
    expect(last?.content).toContain('ASSISTANT: Booked.')
  } finally {
    vi.unstubAllEnvs()
  }
})
