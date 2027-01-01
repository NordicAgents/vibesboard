const tokens = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []

// Okapi BM25. Each passage is one document. Build postings once per revision.
export function bm25(texts: string[]) {
  const postings = new Map<string, Map<number, number>>()
  const lengths = texts.map((text, id) => {
    const words = tokens(text)
    for (const term of words) {
      let entries = postings.get(term)
      if (!entries) {
        entries = new Map()
        postings.set(term, entries)
      }
      entries.set(id, (entries.get(id) ?? 0) + 1)
    }
    return words.length
  })
  const average = lengths.reduce((sum, n) => sum + n, 0) / texts.length || 1
  const k1 = 1.2,
    b = 0.75
  return (query: string, limit = 32) => {
    const scores = new Map<number, number>()
    for (const word of [...new Set(tokens(query))].slice(0, 64)) {
      const docs = postings.get(word)
      if (!docs) continue
      const idf = Math.log(
        1 + (texts.length - docs.size + 0.5) / (docs.size + 0.5)
      )
      for (const [id, tf] of docs) {
        const score =
          (idf * tf * (k1 + 1)) /
          (tf + k1 * (1 - b + (b * lengths[id]) / average))
        scores.set(id, (scores.get(id) ?? 0) + score)
      }
    }
    return [...scores]
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([id]) => id)
  }
}

export function fuseRanks(...lists: number[][]) {
  const scores = new Map<number, number>()
  for (const list of lists) {
    ;[...new Set(list)].forEach((id, i) =>
      scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + i + 1))
    )
  }
  return [...scores].sort((a, b) => b[1] - a[1]).map(([id]) => id)
}
