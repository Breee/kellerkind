import { boxCode, locationPath } from './paths'
import { buildFuzzyIndex } from './fuzzy'
import type { BoxRow, CodeRow, ItemRow, LocationRow } from '@/replica/types'

// F15-03: case- and diacritics-insensitive substring. NFD splits `ö` into `o`
// plus a combining mark; stripping the marks makes `öl` match `Öl`.
export function normaliseSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().trim()
}

export interface ItemResult {
  kind: 'item'
  /** true when the hit is a fuzzy (typo, compound, umlaut) match, not an exact substring (F15-06) */
  approximate: boolean
  id: string
  name: string
  boxId: string
  boxName: string
  location: string
}

export interface BoxResult {
  kind: 'box'
  approximate: boolean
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
  const codeFor = (boxId: string) => boxCode(codes, boxId)?.code ?? null
  const pathFor = (box: BoxRow | undefined) => locationPath(box?.location_id ?? null, locations).join(' / ')

  const liveItems = items.filter((item) => !item.deleted_at)
  const itemText = (item: ItemRow) => [item.name, item.notes, item.barcode, item.product_name]
    .filter(Boolean).map(String).join(' ')
  const itemResult = (item: ItemRow, approximate: boolean): ItemResult => {
    const box = boxFor(item.box_id)
    return {
      kind: 'item', approximate, id: item.id, name: item.name, boxId: item.box_id,
      boxName: box?.name || codeFor(item.box_id) || '', location: pathFor(box),
    }
  }
  const liveBoxes = boxes.filter((box) => !box.deleted_at)
  const boxText = (box: BoxRow) => [box.name, box.notes, codeFor(box.id)].filter(Boolean).map(String).join(' ')
  const boxResult = (box: BoxRow, approximate: boolean): BoxResult => ({
    kind: 'box', approximate, id: box.id, name: box.name || codeFor(box.id) || '',
    code: codeFor(box.id), location: pathFor(box),
  })

  // Exact (F15-03 substring) hits come first; fuzzy hits follow, never hiding exact ones (F15-06).
  const itemIndex = buildFuzzyIndex(liveItems.map((item) => ({ id: item.id, text: itemText(item) })))
  const boxIndex = buildFuzzyIndex(liveBoxes.map((box) => ({ id: box.id, text: boxText(box) })))
  const itemById = new Map(liveItems.map((item) => [item.id, item]))
  const boxById = new Map(liveBoxes.map((box) => [box.id, box]))
  const exactItem = (item: ItemRow) => normaliseSearch(itemText(item)).includes(needle)
  const exactBox = (box: BoxRow) => normaliseSearch(boxText(box)).includes(needle)

  const itemIds = [...liveItems.filter(exactItem).map((item) => item.id),
    ...itemIndex.search(query).filter((id) => !liveItems.some((item) => item.id === id && exactItem(item)))]
  const boxIds = [...liveBoxes.filter(exactBox).map((box) => box.id),
    ...boxIndex.search(query).filter((id) => !liveBoxes.some((box) => box.id === id && exactBox(box)))]

  const exactItemIds = new Set(liveItems.filter(exactItem).map((item) => item.id))
  const foundItems = [...new Set(itemIds)].map((id) => itemResult(itemById.get(id)!, !exactItemIds.has(id)))
  const exactBoxIds = new Set(liveBoxes.filter(exactBox).map((box) => box.id))
  const foundBoxes = [...new Set(boxIds)].map((id) => boxResult(boxById.get(id)!, !exactBoxIds.has(id)))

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
