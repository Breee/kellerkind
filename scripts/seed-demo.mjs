#!/usr/bin/env node
// Fills a running Kellerkind with demo data through the public API.
// Usage: NODE_EXTRA_CA_CERTS=local/certs/ca.crt node scripts/seed-demo.mjs <base-url> <setup-url> <password>
// The setup link is redeemed with the given password, so the demo data belongs to that user.
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [base, setupURL, password] = process.argv.slice(2)
if (!base || !setupURL || !password) {
  console.error('usage: seed-demo.mjs <base-url> <setup-url> <password>')
  process.exit(2)
}

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
function ulid() {
  let time = Date.now()
  let out = ''
  for (let i = 0; i < 10; i++) {
    out = alphabet[time % 32] + out
    time = Math.floor(time / 32)
  }
  for (const byte of randomBytes(16)) out += alphabet[byte % 32]
  return out
}
const code = () => Array.from(randomBytes(10), (b) => alphabet[b % 32]).join('')
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10)

let cookie = ''
async function call(method, path, body, raw) {
  const response = await fetch(base + path, {
    method,
    headers: {
      Origin: base,
      Cookie: cookie,
      'X-Kellerkind-Client': 'v1.seed',
      ...(raw ? { 'Content-Type': 'image/jpeg' } : body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  })
  const set = response.headers.getSetCookie()
  if (set.length) cookie = set.map((line) => line.split(';')[0]).join('; ')
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`)
  return text ? JSON.parse(text) : null
}

const token = setupURL.split('/setup/')[1]
await call('POST', `/api/setup/${token}`, { password })

const rows = []
for (let cursor = 0, more = true; more; ) {
  const page = await call('GET', `/api/sync/pull?cursor=${cursor}`)
  rows.push(...page.rows)
  cursor = page.cursor
  more = page.more
}
const sections = Object.fromEntries(
  rows.filter((row) => row.entity === 'section' && !row.deleted_at).map((row) => [row.slug, row.id]),
)
const sectionIDs = Object.values(sections)
const section = (...slugs) => slugs.map((slug) => sections[slug]).find(Boolean) ?? sectionIDs[0]
const food = section('essen', 'food')
const clothes = section('kleidung', 'clothes')
const camping = section('camping')

const mutations = []
const now = new Date().toISOString()
function put(entity, payload) {
  const id = ulid()
  mutations.push({ client_seq: mutations.length + 1, entity, entity_id: id, op: 'upsert', payload, occurred_at: now })
  return id
}

const tools = put('section', { name: 'Werkzeug', icon: 'wrench', color: '#f59e0b', sort: 10 })

const house = put('location', { name: 'Haus', kind: 'site', sort: 0 })
const cellar = put('location', { name: 'Keller', kind: 'room', parent_id: house, sort: 0 })
const shelfA = put('location', { name: 'Regal A', kind: 'furniture', parent_id: cellar, sort: 0 })
const shelfATop = put('location', { name: 'Fach oben', kind: 'position', parent_id: shelfA, sort: 0 })
const shelfABottom = put('location', { name: 'Fach unten', kind: 'position', parent_id: shelfA, sort: 1 })
const shelfB = put('location', { name: 'Regal B', kind: 'furniture', parent_id: cellar, sort: 1 })
const attic = put('location', { name: 'Dachboden', kind: 'room', parent_id: house, sort: 1 })
const garage = put('location', { name: 'Garage', kind: 'site', sort: 1 })

const scratch = mkdtempSync(join(tmpdir(), 'kellerkind-seed-'))
async function photo(label, from, to) {
  const file = join(scratch, `${label}.jpg`)
  execFileSync('magick', [
    '-size', '1200x900', `gradient:${from}-${to}`,
    '-gravity', 'center', '-pointsize', '110', '-fill', '#f4f1ea', '-annotate', '0', label,
    '-strip', '-quality', '80', file,
  ])
  const bytes = readFileSync(file)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  await call('PUT', `/api/photos/${sha256}`, null, bytes)
  return put('photo', { sha256, mime: 'image/jpeg', width: 1200, height: 900, bytes: bytes.length })
}

const boxes = [
  {
    name: 'Konserven & Vorräte', section: food, location: shelfATop, notes: 'Älteste Dosen nach vorn stellen.',
    photo: ['Vorrat', '#3b4a1a', '#12150a'],
    items: [
      { name: 'Nutella', quantity: 2, unit: 'pcs', expiry: day(120), barcode: '3017620422003', product_name: 'Nutella' },
      { name: 'Passierte Tomaten', quantity: 6, unit: 'pcs', expiry: day(5) },
      { name: 'Kichererbsen', quantity: 3, unit: 'pcs', expiry: day(-12) },
      { name: 'Kokosmilch', quantity: 4, unit: 'pcs', expiry: day(300) },
      { name: 'Apfelmus', quantity: 0, unit: 'pcs', expiry: day(45) },
    ],
  },
  {
    name: 'Nudeln, Reis, Mehl', section: food, location: shelfATop,
    items: [
      { name: 'Spaghetti', quantity: 2.5, unit: 'kg', expiry: day(400) },
      { name: 'Basmatireis', quantity: 1, unit: 'kg', expiry: day(2) },
      { name: 'Weizenmehl 405', quantity: 3, unit: 'kg', expiry: day(-3) },
      { name: 'Haferflocken', quantity: 500, unit: 'g', expiry: day(90) },
    ],
  },
  {
    name: 'Marmelade 2026', section: food, location: shelfABottom, notes: 'Selbst gekocht, August.',
    items: [
      { name: 'Erdbeermarmelade', quantity: 8, unit: 'pcs', expiry: day(250) },
      { name: 'Zwetschgenmus', quantity: 5, unit: 'pcs', expiry: day(250) },
    ],
  },
  {
    name: 'Winterjacken', section: clothes, location: attic, photo: ['Winter', '#27304a', '#0b0c0e'],
    items: [
      { name: 'Daunenjacke blau', quantity: 1 },
      { name: 'Skihose Größe 140', quantity: 2 },
      { name: 'Handschuhe', quantity: 4, unit: 'pack' },
      { name: 'Mützen', quantity: 5 },
    ],
  },
  {
    name: 'Babykleidung 62–74', section: clothes, location: attic, notes: 'Für Tante Jule aufheben.',
    items: [{ name: 'Strampler', quantity: 12 }, { name: 'Bodys', quantity: 20 }, { name: 'Schlafsack', quantity: 2 }],
  },
  {
    name: 'Zelt & Schlafsäcke', section: camping, location: shelfB, photo: ['Camping', '#4a3a1a', '#12150a'],
    items: [
      { name: 'Zelt 4 Personen', quantity: 1 },
      { name: 'Schlafsack', quantity: 4 },
      { name: 'Isomatte', quantity: 4 },
      { name: 'Heringe', quantity: 24 },
    ],
  },
  {
    name: 'Campingküche', section: camping, location: shelfB,
    items: [
      { name: 'Gaskocher', quantity: 1 },
      { name: 'Gaskartusche', quantity: 3, expiry: day(700) },
      { name: 'Töpfe-Set', quantity: 1 },
      { name: 'Trekkingmahlzeit', quantity: 6, unit: 'pack', expiry: day(6) },
    ],
  },
  {
    name: 'Bohrer & Schrauben', section: tools, location: garage,
    items: [
      { name: 'Akkuschrauber', quantity: 1 },
      { name: 'Holzschrauben 4×40', quantity: 200 },
      { name: 'Dübel 8 mm', quantity: 100 },
    ],
  },
  { name: '', section: null, location: null, notes: 'Noch unsortiert – ohne Namen und ohne Ort.', items: [{ name: 'Kabel', quantity: 7 }] },
]

const printed = []
for (const box of boxes) {
  const photoID = box.photo ? await photo(...box.photo) : undefined
  const id = put('box', {
    name: box.name, section_id: box.section ?? '', location_id: box.location ?? '',
    notes: box.notes ?? '', photo_id: photoID ?? '',
  })
  const label = code()
  printed.push(`${label}  ${box.name || '(ohne Namen)'}`)
  put('code', { code: label, box_id: id, created_at: now })
  box.items.forEach((item, sort) => put('item', { unit: 'pcs', ...item, box_id: id, sort }))
}
for (let i = 0; i < 6; i++) put('code', { code: code(), created_at: now })

const answer = await call('POST', '/api/sync/push', { client_id: ulid(), mutations })
if (answer.conflicts.length) {
  console.error(JSON.stringify(answer.conflicts, null, 2))
  process.exit(1)
}
console.log(`pushed ${answer.applied.length} rows, cursor ${answer.cursor}`)
console.log(printed.join('\n'))
