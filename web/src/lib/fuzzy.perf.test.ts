import { describe, expect, it } from 'vitest'
import { buildFuzzyIndex } from './fuzzy'

// #78 DONE: a 5 000-item fixture query takes < 50 ms (phone budget; this runs on the dev machine).
describe('fuzzy index performance (#78)', () => {
  const syllables = ['ha', 'fer', 'mil', 'ch', 'ki', 'che', 'rer', 'bsen', 'ol', 'iv', 'en', 'oel', 'dos', 'to', 'ma', 'ten', 're', 'gal', 'kel', 'ler', 'ste', 'cam', 'ping', 'ko', 'cher', 'lam', 'pe', 'bat', 'te', 'rie', 'spu', 'mit', 'nu', 'del', 'ei', 'er', 'kae', 'se', 'but', 'ter', 'reis']
  let seed = 42
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }
  const vocab = Array.from({ length: 3000 }, () => Array.from({ length: 2 + rnd(2) }, () => syllables[rnd(syllables.length)]).join(''))
  const docs = Array.from({ length: 5000 }, (_, i) => ({ id: `d${i}`, text: `${vocab[rnd(3000)]} ${vocab[rnd(3000)]} Kiste${i % 40}` }))

  it('answers a typo query over 5 000 items in under 50 ms', () => {
    const index = buildFuzzyIndex(docs)
    const queries = ['hafermil', 'kichrebsen', 'campingkocher', 'keler', 'spuelmitl', 'reis kiste3']
    for (const q of queries) index.search(q) // warm up
    const start = performance.now()
    for (const q of queries) index.search(q)
    const perQuery = (performance.now() - start) / queries.length
    expect(perQuery).toBeLessThan(50)
  })
})
