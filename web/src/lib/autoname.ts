import { useEffect } from 'react'
import { useOnline } from './online'
import { LookupError, lookupBarcode } from './lookup'
import { writeEntity } from '@/replica/db'
import { useReplicaList } from '@/replica/hooks'
import type { ItemRow } from '@/replica/types'
import { knownProduct } from './itemtypes'

// F14-09: an item saved without a name carries its barcode as the name.
// That is the marker for "name follows".
export function namePending(item: Pick<ItemRow, 'name' | 'barcode'>): boolean {
  return Boolean(item.barcode) && item.name === item.barcode
}

const RETRY_MS = 60_000
const tried = new Map<string, number>()
let running = false

export async function resolveNames(items: ItemRow[]): Promise<void> {
  if (running) return
  running = true
  try {
    for (const item of items) {
      if (item.deleted_at || !namePending(item) || !item.barcode) continue
      const last = tried.get(item.barcode)
      if (last !== undefined && Date.now() - last < RETRY_MS) continue
      const known = knownProduct(items, item.barcode)
      if (known) { await writeEntity('item', { name: known, product_name: known }, item.id); continue }
      if (!navigator.onLine) continue
      try {
        const product = await lookupBarcode(item.barcode)
        const name = [...product.product_name.trim()].slice(0, 80).join('')
        if (name) await writeEntity('item', { name, product_name: name }, item.id)
        else tried.set(item.barcode, Infinity)
      } catch (cause) {
        if (cause instanceof LookupError && cause.code !== 'upstream_unavailable' && cause.code !== 'rate_limited') {
          tried.set(item.barcode, Infinity)
          continue
        }
        tried.set(item.barcode, Date.now())
        return
      }
    }
  } finally {
    running = false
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
