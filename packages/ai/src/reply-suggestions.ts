export const replyMarker = /<!--\s*SUGGESTIONS:\s*(\{[\s\S]*?\})\s*-->/gi

export function replySuggestions(content: string, count: number): string[] {
  const match = content.matchAll(replyMarker).next().value
  if (!match) return []
  try {
    const values: unknown = JSON.parse(match[1])?.suggestions
    if (!Array.isArray(values)) return []
    const replies = new Set<string>()
    for (const value of values) {
      if (typeof value !== 'string') continue
      const text = value.trim()
      if (text && text.length <= 80) replies.add(text)
      if (replies.size >= count) break
    }
    return [...replies]
  } catch {
    return []
  }
}
