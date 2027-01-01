import type { CollectorResponse } from '@vibesboard/contracts'

export type CollectorTurn = {
  fields: Array<{ label: string; required: boolean }>
  values: Record<string, string>
  completed: boolean
  at: string
}

const normalize = (value: string) =>
  value.trim().replace(/\s+/g, ' ').toLowerCase()

// Only accept values grounded in this visitor turn. The model never owns
// the previous snapshot, timestamps, completion state or revision history.
export function parseAnswers(
  text: string,
  visitorText: string
): Record<string, string> {
  const match = text.match(/<!--\s*ANSWERS:\s*(\{[\s\S]*?\})\s*-->/i)
  if (!match) return {}
  try {
    const data = JSON.parse(match[1])
    const evidence = normalize(visitorText)
    return Object.fromEntries(
      Object.entries(data)
        .flatMap(([key, value]) => {
          if (
            typeof value !== 'string' ||
            !value.trim() ||
            !key.trim() ||
            key.length > 100 ||
            !evidence.includes(normalize(value)) ||
            Object.hasOwn(Object.prototype, key)
          )
            return []
          return [[key.trim(), value.trim()]]
        })
        .slice(0, 50)
    )
  } catch {
    return {}
  }
}

export function mergeResponse(
  previous: CollectorResponse | null,
  turn: CollectorTurn
): CollectorResponse {
  const answers = { ...previous?.answers }
  const history = [...(previous?.history ?? [])]
  const labels = turn.fields.length
    ? turn.fields.map((f) => f.label)
    : Object.keys(answers)
  for (const [key, value] of Object.entries(turn.values)) {
    const label =
      labels.find((l) => normalize(l) === normalize(key)) ??
      (turn.fields.length ? null : key)
    if (!label || Object.hasOwn(Object.prototype, label)) continue
    const before = answers[label]
    if (before === value) continue
    if (before)
      history.push({ field: label, before, after: value, at: turn.at })
    answers[label] = value
  }
  const complete =
    turn.completed &&
    Object.keys(answers).length > 0 &&
    turn.fields.every((f) => !f.required || Object.hasOwn(answers, f.label))
  return {
    answers,
    history,
    completedAt: previous?.completedAt ?? (complete ? turn.at : undefined)
  }
}

export function responseStatus(
  record: CollectorResponse | null | undefined,
  closedAt?: string | null
) {
  if (record?.completedAt)
    return record.history.length ? 'Updated' : 'Completed'
  return closedAt ? 'Incomplete' : 'In progress'
}

export function responsesCsv(headers: string[], rows: string[][]) {
  function cell(value: string) {
    const safe = /^\s*[=+@\-]|^[\t\r\n]/.test(value) ? "'" + value : value
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  return (
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') +
    '\r\n'
  )
}
