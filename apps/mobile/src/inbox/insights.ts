import type { Api } from '../api'
import { agentPath } from './model.ts'

export function sections(answer: string) {
  return answer
    .split(/```chart\s*([\s\S]*?)```/i)
    .map((value, i) => {
      if (i % 2 === 0) return value.trim()
      try {
        const chart = JSON.parse(value)
        if (!Array.isArray(chart.labels) || !Array.isArray(chart.datasets))
          return ''
        const lines = [typeof chart.title === 'string' ? chart.title : '']
        for (const set of chart.datasets.slice(0, 8)) {
          if (!Array.isArray(set.data)) continue
          if (typeof set.label === 'string') lines.push(set.label)
          for (const [index, label] of chart.labels.slice(0, 50).entries()) {
            const n = set.data[index]
            if (typeof label === 'string' && Number.isFinite(n))
              lines.push(label + ' · ' + n.toLocaleString())
          }
        }
        return lines.join('\n').trim()
      } catch {
        return ''
      }
    })
    .filter(Boolean)
}

export async function ask(
  api: Api,
  agentId: string,
  value: string,
  sessionId?: string
) {
  const question = value.trim()
  if (!question || question.length > 2000)
    throw new Error('Enter a question up to 2,000 characters.')
  const response = await api<Response>(
    agentPath(agentId) + '/conversations/ask',
    {
      method: 'POST',
      body: JSON.stringify({ question, sessionId })
    },
    'raw'
  )
  const id = response.headers.get('x-session-id')
  if (!id || (sessionId && id !== sessionId))
    throw new Error('This session could not be verified.')
  const answer = sections(await response.text()).join('\n\n')
  if (!answer)
    throw new Error('No answer was available. Try a different question.')
  return { sessionId: id, question, answer }
}
