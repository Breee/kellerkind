import { useEffect, useSyncExternalStore } from 'react'
import { useOnline } from './online'
import { LookupError, lookupBarcode } from './lookup'
import { dbPromise, getRow, writeEntity } from '@/replica/db'
import { useReplicaList } from '@/replica/hooks'
import type { ItemRow } from '@/replica/types'
import { knownProduct } from './itemtypes'

// F14-09: an item saved without a name carries its barcode as the name.
export function namePending(item: Pick<ItemRow, 'name' | 'barcode'>): boolean {
  return Boolean(item.barcode) && item.name === item.barcode
}

export type NameLookup = { state: 'pending' | 'not_found' | 'unavailable'; at: number }
const OUTCOME_MS = 24 * 60 * 60_000
const RETRY_MS = 60_000
const key = (barcode: string) => `barcode-name:${barcode}`
const listeners = new Set<() => void>()
const cache = new Map<string, NameLookup | null>()
let snapshot = 0
let running = false

function notify(): void {
  snapshot++
  listeners.forEach((listener) => listener())
}

async function remembered(barcode: string): Promise<NameLookup | null> {
  if (cache.has(barcode)) return cache.get(barcode) ?? null
  const value = (await (await dbPromise).get('meta', key(barcode)))?.value
  if (typeof value !== 'string') {
    cache.set(barcode, null)
    return null
  }
  let result: NameLookup | null = null
  try {
    const parsed = JSON.parse(value) as Partial<NameLookup>
    if (['pending', 'not_found', 'unavailable'].includes(parsed.state ?? '') && typeof parsed.at === 'number') {
      result = parsed as NameLookup
    }
  } catch { /* Invalid disposable lookup metadata is a cache miss. */ }
  cache.set(barcode, result)
  return result
}

async function remember(barcode: string, outcome: NameLookup): Promise<void> {
  await (await dbPromise).put('meta', { key: key(barcode), value: JSON.stringify(outcome) })
  cache.set(barcode, outcome)
  notify()
}

export function useNameLookup(barcode: string | null): NameLookup | null {
  const online = useOnline()
  useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }, () => snapshot, () => 0)
  const stored = barcode ? cache.get(barcode) : undefined
  useEffect(() => {
    if (barcode && stored === undefined) void remembered(barcode).then(notify)
  }, [barcode, stored])
  if (!barcode) return null
  if (!online) return { state: 'pending', at: 0 }
  if (stored) return stored
  return { state: 'pending', at: 0 }
}

// The lookup may outlive a manual edit. Only its original placeholder may change.
async function applyLookup(item: ItemRow, product: { product_name: string }): Promise<void> {
  const name = [...product.product_name.trim()].slice(0, 80).join('')
  if (!item.barcode) return
  if (!name) { await remember(item.barcode, { state: 'not_found', at: Date.now() }); return }
  const current = await getRow<ItemRow>('item', item.id)
  if (current && !current.deleted_at && namePending(current)) {
    await writeEntity('item', { name, product_name: name }, item.id)
  }
}

export async function resolveNames(items: ItemRow[]): Promise<void> {
  if (running) return
  running = true
  try {
    for (const item of items) {
      if (item.deleted_at || !namePending(item) || !item.barcode) continue
      const known = knownProduct(items, item.barcode)
      if (known) {
        const current = await getRow<ItemRow>('item', item.id)
        if (current && !current.deleted_at && namePending(current)) {
          await writeEntity('item', { name: known, product_name: known }, item.id)
        }
        continue
      }
      if (!navigator.onLine) continue
      const last = await remembered(item.barcode)
      const retryAfter = last?.state === 'not_found' ? OUTCOME_MS : RETRY_MS
      if (last && Date.now() - last.at < retryAfter) continue
      try {
        const product = await lookupBarcode(item.barcode)
        await applyLookup(item, product)
      } catch (cause) {
        const notFound = cause instanceof LookupError && cause.code === 'not_found'
        await remember(item.barcode, { state: notFound ? 'not_found' : 'unavailable', at: Date.now() })
        if (!notFound) return
      }
    }
  } finally {
    running = false
  }
}

// Explicit per-barcode retry (#91): one lookup, outcome remembered like the automatic path.
// Always asks the external database; stores its name as product_name on every
// occurrence and names only placeholder rows, so user-entered names are kept.
export async function syncBarcode(items: ItemRow[], barcode: string): Promise<NameLookup['state'] | 'found'> {
  try {
    const product = await lookupBarcode(barcode)
    const name = [...product.product_name.trim()].slice(0, 80).join('')
    if (!name) {
      await remember(barcode, { state: 'not_found', at: Date.now() })
      return 'not_found'
    }
    for (const item of items) {
      if (item.barcode !== barcode || item.deleted_at) continue
      const current = await getRow<ItemRow>('item', item.id)
      if (!current || current.deleted_at) continue
      const patch: Partial<ItemRow> = {}
      if (current.product_name !== name) patch.product_name = name
      if (namePending(current)) patch.name = name
      if (Object.keys(patch).length) await writeEntity('item', patch, item.id)
    }
    await (await dbPromise).delete('meta', key(barcode))
    cache.set(barcode, null)
    notify()
    return 'found'
  } catch (cause) {
    const notFound = cause instanceof LookupError && cause.code === 'not_found'
    const state = notFound ? 'not_found' : 'unavailable'
    await remember(barcode, { state, at: Date.now() })
    return state
  }
}

export function useAutoNames(): void {
  const online = useOnline()
  const items = useReplicaList<ItemRow>('item', false)
  useEffect(() => {
    void resolveNames(items)
    const timer = setInterval(() => void resolveNames(items), RETRY_MS)
    return () => clearInterval(timer)
  }, [online, items])
}

// F14-11: a household name override writes only placeholders and the shared remembered name.
export async function saveBarcodeName(rows: ItemRow[], current: string | null, value: string): Promise<void> {
  const name = value.trim()
  if (!name || name === current) return
  for (const item of rows) {
    if (item.deleted_at || item.name === name) continue
    if (item.name !== item.barcode && item.name !== current) continue
    await writeEntity('item', { name }, item.id)
  }
}
