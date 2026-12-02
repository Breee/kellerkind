import type { BoxRow, ItemRow, SectionRow } from '@/replica/types'

// F20: the item type decides which add form opens.
export const ITEM_TYPES = ['pantry', 'freezer', 'clothes', 'things', 'supplies'] as const
export type ItemType = (typeof ITEM_TYPES)[number]

export function isItemType(value: string | null | undefined): value is ItemType {
  return ITEM_TYPES.includes(value as ItemType)
}

// The section decides; a box without a section carries its own choice.
export function boxItemType(box: Pick<BoxRow, 'section_id' | 'item_type'>, sections: SectionRow[]): ItemType | null {
  const section = sections.find((row) => row.id === box.section_id)
  if (section) return isItemType(section.item_type) ? section.item_type : 'things'
  return isItemType(box.item_type) ? box.item_type : null
}

// An item carries its own type; older items fall back to the box's type.
export function itemItemType(item: Pick<ItemRow, 'item_type'>, boxType: ItemType | null): ItemType | null {
  return isItemType(item.item_type) ? item.item_type : boxType
}

export const usesBarcode = (type: ItemType) => type === 'pantry' || type === 'freezer' || type === 'supplies'
export const photoFirst = (type: ItemType) => type === 'clothes' || type === 'things'

// Best quality in the freezer, months (USDA/FDA cold storage chart, lower bound).
export const FREEZER_KINDS = [
  ['meat', 4], ['fish', 3], ['vegetables', 10], ['meal', 3], ['bread', 3], ['other', 6],
] as const
export type FreezerKind = (typeof FREEZER_KINDS)[number][0]

export const SEASONS = ['winter', 'summer', 'all'] as const

export function today(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split('-').map(Number)
  const target = new Date(year, month - 1 + months, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(day, last))
  return today(target)
}

export function suggestBestBy(kind: string, frozenOn: string): string | null {
  const months = FREEZER_KINDS.find(([key]) => key === kind)?.[1]
  return months && /^\d{4}-\d{2}-\d{2}$/.test(frozenOn) ? addMonths(frozenOn, months) : null
}

// F14-11: the household's own items are the barcode cache. Works offline,
// deleted items count too (we buy the same things again).
export function knownProduct(items: ItemRow[], barcode: string | null): string | null {
  if (!barcode) return null
  let best: ItemRow | null = null
  for (const item of items) {
    if (item.barcode !== barcode || !item.name || item.name === barcode) continue
    if (!best || item.updated_at > best.updated_at) best = item
  }
  return best?.name ?? null
}

export function suggestions(items: ItemRow[], field: 'name' | 'person' | 'tag' | 'size'): string[] {
  const seen = new Set<string>()
  for (const item of items) {
    const value = item[field]
    if (value && !(field === 'name' && item.name === item.barcode)) seen.add(value)
  }
  return [...seen].sort((a, b) => a.localeCompare(b)).slice(0, 200)
}
