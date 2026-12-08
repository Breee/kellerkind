// PoC 08: fuzzy search over a household replica.
// Compares a q-gram index with bounded Damerau-Levenshtein (own code) and MiniSearch 7.2.0.
// Checks quality on a German fixture and timing at 5 000 items.
import MiniSearch from 'minisearch'

// --- normalisation (F15-03 + plural/ß handling) ---------------------------
export function norm(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').toLocaleLowerCase('de').trim()
}
// light German plural stem: strips common endings for matching only
export function stem(w) {
  return w.replace(/(en|er|es|e|s|n)$/, (m) => (w.length - m.length >= 3 ? '' : m))
}
const tokens = (s) => norm(s).split(/[^a-z0-9]+/).filter(Boolean)

// --- own q-gram index over the vocabulary ----------------------------------
// Items are reduced to a vocabulary of distinct words; the q-gram index maps
// q-grams to vocabulary words (small), not to items (large).
const Q = 2
function qgrams(w) {
  const p = `#${w}#`
  const out = []
  for (let i = 0; i + Q <= p.length; i++) out.push(p.slice(i, i + Q))
  return out
}
// German fold applied to BOTH documents and queries: ö->o, ü->u, ä->a, oe->o, ue->u, ae->a, ß->ss
export function fold(s) {
  return norm(s).replace(/oe/g, 'o').replace(/ue/g, 'u').replace(/ae/g, 'a')
}
// Optimal string alignment distance (restricted Damerau) with cut-off.
export function osa(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1
  const d = []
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
export const allowed = (w) => (w.length <= 3 ? 0 : w.length <= 6 ? 1 : 2)
// Match one query word against one document word: 0 exact, 0.5 prefix/substring
// (compound parts and typing-in-progress), else edit distance within the allowance.
export function wordScore(qw, dw) {
  if (qw === dw) return 0
  if (qw.length >= 2 && dw.startsWith(qw)) return 0.5
  if (qw.length >= 3 && dw.includes(qw)) return 0.5
  const k = allowed(qw)
  const dist = osa(qw, dw, k)
  return dist <= k ? dist + 1 : Infinity
}

export class QGramIndex {
  constructor() { this.docs = []; this.vocab = new Map(); this.post = new Map() }
  add(id, text) {
    const words = fold(text).split(/[^a-z0-9]+/).filter(Boolean)
    const idx = this.docs.push({ id, words }) - 1
    for (const w of new Set(words)) {
      if (!this.vocab.has(w)) {
        this.vocab.set(w, new Set())
        for (const g of new Set(qgrams(w))) {
          if (!this.post.has(g)) this.post.set(g, [])
          this.post.get(g).push(w)
        }
      }
      this.vocab.get(w).add(idx)
    }
  }
  // words of the vocabulary that could match qw: exact/prefix/substring by scan of the
  // vocabulary (cheap: vocabulary << items), typos by q-gram candidate filter.
  candidatesFor(qw) {
    const cand = new Set()
    for (const w of this.vocab.keys()) if (w === qw || w.startsWith(qw) || (qw.length >= 3 && w.includes(qw))) cand.add(w)
    const k = allowed(qw)
    if (k > 0) {
      const counts = new Map()
      for (const g of new Set(qgrams(qw))) for (const w of this.post.get(g) ?? []) counts.set(w, (counts.get(w) ?? 0) + 1)
      const need = Math.max(1, qgrams(qw).length - 2 * k * Q)
      for (const [w, c] of counts) if (c >= need) cand.add(w)
    }
    return cand
  }
  search(query) {
    const qWords = fold(query).split(/[^a-z0-9]+/).filter(Boolean)
    if (!qWords.length) return []
    // per query word: docs that contain a matching vocabulary word, with the best score
    const perWord = qWords.map((qw) => {
      const m = new Map()
      for (const w of this.candidatesFor(qw)) {
        const s = wordScore(qw, w)
        if (s === Infinity) continue
        for (const d of this.vocab.get(w)) m.set(d, Math.min(m.get(d) ?? Infinity, s))
      }
      return m
    })
    const result = []
    const first = perWord[0]
    for (const d of first.keys()) {
      let total = 0
      let ok = true
      for (const m of perWord) {
        if (!m.has(d)) { ok = false; break }
        total += m.get(d)
      }
      if (ok) result.push([d, total])
    }
    return result.sort((a, b) => a[1] - b[1]).map(([d]) => this.docs[d].id)
  }
}

// --- fixture ----------------------------------------------------------------
export const FIXTURE = [
  ['i1', 'Hafermilch', 'Dachboden Kiste 3'],
  ['i2', 'Kichererbsen', 'Keller Regal links'],
  ['i3', 'Olivenöl', 'Keller Regal rechts'],
  ['i4', 'Eier', 'Kühlschrank'],
  ['i5', 'Campingkocher', 'Dachboden Kiste 7'],
  ['i6', 'Stirnlampe', 'Dachboden Kiste 7'],
  ['i7', 'Spülmittel', 'Abstellraum Regal 2'],
  ['i8', 'Toilettenpapier', 'Abstellraum Regal 1'],
  ['i9', 'Weiße Bohnen', 'Keller Regal links'],
  ['i10', 'Nudeln Spaghetti', 'Keller Regal rechts'],
]
// [query, expected id, kind]
export const CASES = [
  ['Kichrebsen', 'i2', 'typo'],
  ['Haferdrink', 'i1', 'synonym-miss'], // expected to fail: no synonym list
  ['Milch Hafer', 'i1', 'word-order'],
  ['Oel', 'i3', 'umlaut-free'],
  ['Öl', 'i3', 'umlaut'],
  ['Ei', 'i4', 'plural'],
  ['Eiern', 'i4', 'dative-plural'],
  ['Campingkocher', 'i5', 'exact'],
  ['Campingkocer', 'i5', 'typo-dropped'],
  ['Stirn Lampe', 'i6', 'split-compound'],
  ['Stirnlampe', 'i6', 'exact'],
  ['Spuelmittel', 'i7', 'ue-transliteration'],
  ['Toilett', 'i8', 'prefix'],
  ['weisse Bohnen', 'i9', 'ß-ss-umlaut'],
  ['Spagetti', 'i10', 'typo'],
  ['Dachboden', 'i5', 'location-word'],
]

// --- evaluation -------------------------------------------------------------
function runQuality() {
  const own = new QGramIndex()
  for (const [id, name, place] of FIXTURE) own.add(id, `${name} ${place}`)
  const ms = new MiniSearch({ fields: ['text'], storeFields: ['id'], searchOptions: { fuzzy: 0.2, prefix: true } })
  ms.addAll(FIXTURE.map(([id, name, place]) => ({ id, text: norm(`${name} ${place}`) })))
  let ownOk = 0, msOk = 0
  const rows = []
  for (const [q, want, kind] of CASES) {
    const a = own.search(q).slice(0, 3)
    const b = ms.search(norm(q)).slice(0, 3).map((r) => r.id)
    const oa = a.includes(want), ob = b.includes(want)
    ownOk += oa ? 1 : 0; msOk += ob ? 1 : 0
    rows.push(`${oa ? 'ok  ' : 'MISS'} ${ob ? 'ok  ' : 'MISS'} ${kind.padEnd(18)} ${q}`)
  }
  console.log('own q-gram  minisearch  kind               query')
  console.log(rows.join('\n'))
  console.log(`top-3 hits: own ${ownOk}/${CASES.length}, minisearch ${msOk}/${CASES.length}`)
  return { ownOk, msOk, total: CASES.length }
}

function runTiming() {
  const N = 5000
  // 3000-word vocabulary from random syllables, so the vocabulary cost is realistic
  const syl = ['ha','fer','mil','ch','ki','che','rer','bsen','ol','iv','en','oel','dos','to','ma','ten','re','gal','kel','ler','ki','ste','cam','ping','ko','cher','lam','pe','bat','te','rie','spu','el','mit','tel','nu','del','ei','er','kae','se','but','ter','reis']
  let seed = 42
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }
  const vocab = Array.from({ length: 3000 }, () => Array.from({ length: 2 + rnd(2) }, () => syl[rnd(syl.length)]).join(''))
  const docs = Array.from({ length: N }, (_, i) => ({ id: `d${i}`, text: `${vocab[rnd(3000)]} ${vocab[rnd(3000)]} Kiste${i % 40}` }))
  const queries = ['hafermil', 'kichrebsen', 'campingkocher', 'keler', 'spuelmitl', 'reis kiste3']
  const t0 = performance.now()
  const own = new QGramIndex()
  for (const d of docs) own.add(d.id, d.text)
  const buildOwn = performance.now() - t0
  const t1 = performance.now()
  const ms = new MiniSearch({ fields: ['text'], storeFields: ['id'], searchOptions: { fuzzy: 0.2, prefix: true } })
  ms.addAll(docs.map((d) => ({ ...d, text: norm(d.text) })))
  const buildMs = performance.now() - t1
  const timeQ = (fn) => { const t = performance.now(); for (let r = 0; r < 20; r++) for (const q of queries) fn(q); return ((performance.now() - t) / (20 * queries.length)).toFixed(3) }
  console.log(`5000 items: own build ${buildOwn.toFixed(0)} ms, minisearch build ${buildMs.toFixed(0)} ms`)
  console.log(`query avg ms: own ${timeQ((q) => own.search(q))}, minisearch ${timeQ((q) => ms.search(norm(q)))}`)
}

runQuality()
runTiming()
