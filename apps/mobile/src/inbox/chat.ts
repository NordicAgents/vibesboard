import type { Api } from '../api'
import { agentPath, readChatResult } from './model.ts'

export interface Session {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>
  conversationId?: string
  handoffAgentId?: string
  complete?: boolean
}

export async function sendTurn(
  api: Api,
  agentId: string,
  session: Session,
  value: string
): Promise<Session> {
  const content = value.trim()
  if (!content || content.length > 2000)
    throw new Error('Check your message length.')
  if (session.complete || session.messages.length >= 100)
    throw new Error('Start a new chat.')
  const messages = [...session.messages, { role: 'user' as const, content }]
  const response = await api<Response>(
    agentPath(agentId) + '/chat',
    {
      method: 'POST',
      body: JSON.stringify({
        messages,
        conversationId: session.conversationId,
        handoffAgentId: session.handoffAgentId
      })
    },
    'raw'
  )
  const conversationId = response.headers.get('x-conversation-id')
  if (
    !conversationId ||
    (session.conversationId && session.conversationId !== conversationId)
  ) {
    throw new Error(
      'Chat session could not be verified. Check your history before retrying.'
    )
  }
  const result = readChatResult(await response.text())
  if (!result.text && !result.complete && !result.handoffAgentId)
    throw new Error('The agent returned an empty response.')
  const history: Session['messages'] = [
    ...messages,
    { role: 'assistant', content: result.text }
  ]
  return {
    messages: history,
    conversationId,
    handoffAgentId: result.handoffAgentId ?? session.handoffAgentId,
    // The chat API rejects history exceeding these bounds. Never truncate earlier turns.
    complete:
      result.complete || history.length >= 100 || result.text.length > 2000
  }
}
