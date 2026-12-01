#!/usr/bin/env node
// Fills a running Kellerkind with demo data through the public API.
// Usage: NODE_EXTRA_CA_CERTS=local/certs/ca.crt node scripts/seed-demo.mjs <base-url> <setup-url> <password>
// The setup link is redeemed with the given password, so the demo data belongs to that user.
import { randomBytes } from 'node:crypto'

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

const at = (plan_x, plan_y, plan_w, plan_h) => ({ plan_x, plan_y, plan_w, plan_h })
const house = put('location', { name: 'Haus', kind: 'site', sort: 0 })
const cellar = put('location', { name: 'Keller', kind: 'room', parent_id: house, sort: 0, ...at(0, 6, 8, 6) })
const shelfA = put('location', { name: 'Regal A', kind: 'furniture', parent_id: cellar, sort: 0, ...at(0, 0, 2, 7) })
const [shelfATop, , shelfABottom] = [1, 2, 3].map((n, i) => put('location', { name: `Fach ${n}`, kind: 'position', parent_id: shelfA, sort: i, ...at(0, i * 4, 12, 4) }))
const shelfB = put('location', { name: 'Regal B', kind: 'furniture', parent_id: cellar, sort: 1, ...at(3, 0, 6, 2) })
const [shelfBLeft, shelfBRight] = [1, 2, 3, 4].map((n, i) => put('location', { name: `Fach ${n}`, kind: 'position', parent_id: shelfB, sort: i, ...at((i % 2) * 6, Math.floor(i / 2) * 6, 6, 6) }))
const chest = put('location', { name: 'Tiefkühltruhe', kind: 'furniture', icon: 'freezer', parent_id: cellar, sort: 2, ...at(8, 9, 4, 3) })
put('location', { name: 'Werkzeugschrank', kind: 'furniture', icon: 'cabinet', parent_id: cellar, sort: 3, ...at(10, 0, 2, 6) })
put('location', { name: 'Weinregal', kind: 'furniture', parent_id: cellar, sort: 4, ...at(0, 9, 4, 3) })
const attic = put('location', { name: 'Dachboden', kind: 'room', parent_id: house, sort: 1, ...at(0, 0, 12, 4), grid_w: 8, grid_h: 5 })
const pile = put('location', { name: 'Kistenstapel', kind: 'stack', parent_id: attic, sort: 0, ...at(1, 1, 3, 3) })
const garage = put('location', { name: 'Garage', kind: 'site', sort: 1 })

const freezer = rows.find((row) => row.entity === 'section' && !row.deleted_at && row.item_type === 'freezer')?.id
  ?? put('section', { name: 'Tiefkühltruhe', icon: 'snowflake', color: '#38bdf8', sort: 11, item_type: 'freezer' })

const boxes = [
  {
    code: 'DOSE-KELLER-101', name: 'Konserven & Vorräte', icon: 'apple', section: food, location: shelfATop,
    notes: 'Älteste Dosen nach vorn stellen.',
    items: [
      { name: 'Nutella', quantity: 2, expiry: day(120), barcode: '3017620422003', product_name: 'Nutella' },
      { name: 'Passierte Tomaten', quantity: 6, expiry: day(5) },
      { name: 'Kichererbsen', quantity: 3, expiry: day(-12) },
      { name: 'Kokosmilch', quantity: 4, expiry: day(300) },
      { name: 'Apfelmus', quantity: 0, expiry: day(45) },
    ],
  },
  {
    code: 'NUDEL-REIS-102', name: 'Nudeln, Reis, Mehl', icon: 'package', section: food, location: shelfATop,
    items: [
      { name: 'Spaghetti', quantity: 2.5, unit: 'kg', expiry: day(400) },
      { name: 'Basmatireis', quantity: 1, unit: 'kg', expiry: day(2) },
      { name: 'Weizenmehl 405', quantity: 3, unit: 'kg', expiry: day(-3) },
      { name: 'Haferflocken', quantity: 500, unit: 'g', expiry: day(90) },
    ],
  },
  {
    code: 'OBST-GLAS-103', name: 'Marmelade 2026', icon: 'fruit', section: food, location: shelfABottom,
    notes: 'Selbst gekocht, August.',
    items: [
      { name: 'Erdbeermarmelade', quantity: 8, expiry: day(250) },
      { name: 'Zwetschgenmus', quantity: 5, expiry: day(250) },
    ],
  },
  {
    code: 'FROST-FACH-104', name: 'Truhe, Korb links', icon: 'snowflake', section: freezer, location: chest,
    items: [
      { name: 'Hackfleisch', quantity: 3, unit: 'pack', kind: 'meat', frozen_on: day(-100), expiry: day(20) },
      { name: 'Lachsfilet', quantity: 4, kind: 'fish', frozen_on: day(-30), expiry: day(60) },
      { name: 'Erbsen', quantity: 2, unit: 'pack', kind: 'vegetables', frozen_on: day(-14), expiry: day(290) },
      { name: 'Lasagne', quantity: 2, kind: 'meal', frozen_on: day(-85), expiry: day(4) },
      { name: 'Brötchen', quantity: 10, kind: 'bread', frozen_on: day(-7), expiry: day(83) },
    ],
  },
  {
    code: 'WINTER-JACKE-105', name: 'Winterjacken', icon: 'shirt', section: clothes, location: pile,
    items: [
      { name: 'Daunenjacke blau', quantity: 1, size: 'L', person: 'Bree', season: 'winter' },
      { name: 'Skihose', quantity: 2, size: '140', person: 'Mika', season: 'winter' },
      { name: 'Handschuhe', quantity: 4, unit: 'pack', season: 'winter' },
      { name: 'Mützen', quantity: 5, season: 'winter' },
    ],
  },
  {
    code: 'BABY-KLEIN-106', name: 'Babykleidung 62–74', icon: 'baby', section: clothes, location: pile,
    notes: 'Für Tante Jule aufheben.',
    items: [
      { name: 'Strampler', quantity: 12, size: '68', season: 'all' },
      { name: 'Bodys', quantity: 20, size: '62–74', season: 'all' },
      { name: 'Schlafsack', quantity: 2, size: '70', season: 'winter' },
    ],
  },
  {
    code: 'ZELT-WALD-107', name: 'Zelt & Schlafsäcke', icon: 'tent', section: camping, location: shelfBLeft,
    items: [
      { name: 'Zelt 4 Personen', quantity: 1, tag: 'Zelt' },
      { name: 'Schlafsack', quantity: 4, tag: 'Schlafen' },
      { name: 'Isomatte', quantity: 4, tag: 'Schlafen' },
      { name: 'Heringe', quantity: 24, tag: 'Zelt' },
    ],
  },
  {
    code: 'KOCHER-GAS-108', name: 'Campingküche', icon: 'coffee', section: camping, location: shelfBRight,
    items: [
      { name: 'Gaskocher', quantity: 1, tag: 'Kochen' },
      { name: 'Gaskartusche', quantity: 3, tag: 'Kochen' },
      { name: 'Töpfe-Set', quantity: 1, tag: 'Kochen' },
    ],
  },
  {
    code: 'BOHRER-HOLZ-109', name: 'Bohrer & Schrauben', icon: 'wrench', section: tools, location: garage,
    items: [
      { name: 'Akkuschrauber', quantity: 1, tag: 'Elektro' },
      { name: 'Holzschrauben 4×40', quantity: 200 },
      { name: 'Dübel 8 mm', quantity: 100 },
    ],
  },
  {
    code: 'RAD-KETTE-110', name: 'Fahrradteile', icon: 'bike', section: tools, location: garage,
    items: [{ name: 'Schlauch 28"', quantity: 3 }, { name: 'Kettenöl', quantity: 1 }, { name: 'Flickzeug', quantity: 2 }],
  },
  {
    code: 'LICHT-STERN-111', name: 'Weihnachtsdeko', icon: 'gift', section: null, location: pile, type: 'things',
    items: [{ name: 'Lichterkette', quantity: 4 }, { name: 'Christbaumkugeln', quantity: 36 }, { name: 'Krippe', quantity: 1 }],
  },
  {
    code: 'KABEL-WIRR-112', name: '', icon: 'cable', section: null, location: null, type: 'things',
    notes: 'Noch unsortiert – ohne Namen und ohne Ort.', items: [{ name: 'Kabel', quantity: 7 }],
  },
]

const printed = []
for (const box of boxes) {
  const placed = box.location ? new Date(Date.now() - (boxes.length - boxes.indexOf(box)) * 60000).toISOString() : ''
  const id = put('box', {
    name: box.name, section_id: box.section ?? '', location_id: box.location ?? '',
    notes: box.notes ?? '', icon: box.icon, item_type: box.type ?? '', placed_at: placed,
  })
  printed.push(`${box.code}  ${id}  ${box.name || '(ohne Namen)'}`)
  put('code', { code: box.code, box_id: id, created_at: now })
  box.items.forEach((item, sort) => put('item', { unit: 'pcs', ...item, box_id: id, sort }))
}
for (const code of ['APFEL-BAUM-201', 'MOND-FLUSS-202', 'TURM-WOLKE-203', 'IGEL-LAUB-204']) put('code', { code, created_at: now })

const answer = await call('POST', '/api/sync/push', { client_id: ulid(), mutations })
if (answer.conflicts.length) {
  console.error(JSON.stringify(answer.conflicts, null, 2))
  process.exit(1)
}
console.log(`pushed ${answer.applied.length} rows, cursor ${answer.cursor}`)
console.log(printed.join('\n'))
