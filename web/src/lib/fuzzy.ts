// Fuzzy matching for search (F15-03, F15-06). Ported from pocs/08-fuzzy-search.
// Query and documents are folded the same way; a document matches when every query
// word matches some word of it (exact, prefix, compound substring, or a typo within
// the allowance). Ranking: total score, lower is better.

export function foldWord(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss').toLocaleLowerCase('de')
    .replace(/oe/g, 'o').replace(/ue/g, 'u').replace(/ae/g, 'a')
}

export function foldWords(value: string): string[] {
  return foldWord(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

const Q = 2

function qgrams(word: string): string[] {
  const padded = `#${word}#`
  const out: string[] = []
  for (let i = 0; i + Q <= padded.length; i++) out.push(padded.slice(i, i + Q))
  return out
}

// Restricted Damerau-Levenshtein with a cut-off: returns max + 1 when it exceeds max.
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  const d: number[][] = []
  for (let i = 0; i <= a.length; i++) d.push([i])
  for (let j = 0; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 1)
      d[i][j] = v
      if (v < rowMin) rowMin = v
    }
    if (rowMin > max) return max + 1
  }
  return d[a.length][b.length]
}

export function typoAllowance(word: string): number {
  return word.length <= 3 ? 0 : word.length <= 6 ? 1 : 2
}

// Score of one query word against one document word. 0 exact, 0.5 prefix or
// compound part, 1+ typo distance, Infinity when no match.
export function wordScore(query: string, word: string): number {
  if (query === word) return 0
  if (query.length >= 2 && word.startsWith(query)) return 0.5
  if (query.length >= 3 && word.includes(query)) return 0.5
  const k = typoAllowance(query)
  if (k === 0) return Infinity
  const dist = editDistance(query, word, k)
  return dist <= k ? dist + 1 : Infinity
}

export interface FuzzyIndex<T> {
  /** Returns document ids that match, best first. */
  search(query: string): T[]
}

// Index of documents (id + text). The vocabulary is indexed by q-grams, so typo
// candidates come from the vocabulary, not from every document.
export function buildFuzzyIndex<T>(docs: { id: T; text: string }[]): FuzzyIndex<T> {
  const words: string[][] = docs.map((doc) => foldWords(doc.text))
  const vocab = new Map<string, number[]>()
  words.forEach((list, index) => {
    for (const word of new Set(list)) {
      const hits = vocab.get(word)
      if (hits) hits.push(index)
      else vocab.set(word, [index])
    }
  })
  const postings = new Map<string, string[]>()
  for (const word of vocab.keys()) {
    for (const gram of new Set(qgrams(word))) {
      const list = postings.get(gram)
      if (list) list.push(word)
      else postings.set(gram, [word])
    }
  }

  const candidates = (query: string): string[] => {
    const found = new Set<string>()
    for (const word of vocab.keys()) {
      if (word === query || word.startsWith(query) || (query.length >= 3 && word.includes(query))) found.add(word)
    }
    const k = typoAllowance(query)
    if (k > 0) {
      const counts = new Map<string, number>()
      const grams = new Set(qgrams(query))
      for (const gram of grams) for (const word of postings.get(gram) ?? []) counts.set(word, (counts.get(word) ?? 0) + 1)
      const need = Math.max(1, grams.size - 2 * k * Q)
      for (const [word, count] of counts) if (count >= need) found.add(word)
    }
    return [...found]
  }

  return {
    search(query: string): T[] {
      const queryWords = foldWords(query)
      if (queryWords.length === 0) return []
      const perWord = queryWords.map((queryWord) => {
        const best = new Map<number, number>()
        for (const word of candidates(queryWord)) {
          const score = wordScore(queryWord, word)
          if (score === Infinity) continue
          for (const index of vocab.get(word) ?? []) {
            if (score < (best.get(index) ?? Infinity)) best.set(index, score)
          }
        }
        return best
      })
      const ranked: [number, number][] = []
      for (const index of perWord[0].keys()) {
        let total = 0
        let ok = true
        for (const best of perWord) {
          const score = best.get(index)
          if (score === undefined) { ok = false; break }
          total += score
        }
        if (ok) ranked.push([index, total])
      }
      ranked.sort((a, b) => a[1] - b[1] || a[0] - b[0])
      return ranked.map(([index]) => docs[index].id)
    },
  }
}
