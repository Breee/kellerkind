import { locationPath } from './paths'
import type { BoxRow, CodeRow, ItemRow, LocationRow } from '@/replica/types'

// F15-03: case- and diacritics-insensitive substring. NFD splits `ö` into `o`
// plus a combining mark; stripping the marks makes `öl` match `Öl`.
export function normaliseSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().trim()
}

export interface ItemResult {
  kind: 'item'
  id: string
  name: string
  boxId: string
  boxName: string
  location: string
}

export interface BoxResult {
  kind: 'box'
  id: string
  name: string
  code: string | null
  location: string
}

export type SearchResult = ItemResult | BoxResult

export function searchReplica(
  query: string,
  items: ItemRow[],
  boxes: BoxRow[],
  codes: CodeRow[],
  locations: LocationRow[],
): { items: ItemResult[]; boxes: BoxResult[] } {
  const needle = normaliseSearch(query)
  if (!needle) return { items: [], boxes: [] }

  const boxFor = (id: string) => boxes.find((box) => box.id === id && !box.deleted_at)
  const codeFor = (boxId: string) => codes.find((code) => code.box_id === boxId && !code.deleted_at)?.code ?? null
  const pathFor = (box: BoxRow | undefined) => locationPath(box?.location_id ?? null, locations).join(' / ')

  const foundItems: ItemResult[] = items
    .filter((item) => !item.deleted_at)
    .filter((item) => {
      const haystack = [item.name, item.notes, item.barcode, item.product_name]
        .filter(Boolean).map((part) => normaliseSearch(String(part))).join(' ')
      return haystack.includes(needle)
    })
    .map((item) => {
      const box = boxFor(item.box_id)
      return {
        kind: 'item' as const, id: item.id, name: item.name, boxId: item.box_id,
        boxName: box?.name || codeFor(item.box_id) || '', location: pathFor(box),
      }
    })

  const foundBoxes: BoxResult[] = boxes
    .filter((box) => !box.deleted_at)
    .filter((box) => {
      const haystack = [box.name, box.notes, codeFor(box.id)]
        .filter(Boolean).map((part) => normaliseSearch(String(part))).join(' ')
      return haystack.includes(needle)
    })
    .map((box) => ({
      kind: 'box' as const, id: box.id, name: box.name || codeFor(box.id) || '',
      code: codeFor(box.id), location: pathFor(box),
    }))

  return { items: foundItems, boxes: foundBoxes }
}

const RECENTS_KEY = 'kellerkind:recent-boxes'

export function recordRecentBox(id: string): void {
  try {
    const current = JSON.parse(localStorage.getItem(RECENTS_KEY) ?? '[]') as string[]
    localStorage.setItem(RECENTS_KEY, JSON.stringify([id, ...current.filter((value) => value !== id)].slice(0, 10)))
  } catch {
    // Recents are a nicety; search itself works without them.
  }
}

export function recentBoxIds(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENTS_KEY) ?? '[]') as string[]
  } catch {
    return []
  }
}
