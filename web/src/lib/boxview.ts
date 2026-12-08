import type { ItemRow } from '@/replica/types'
import { isItemType, itemItemType, type ItemType } from './itemtypes'

// F23-03: default icon per item type, from the bundled set in web/public/icons/.
export const TYPE_ICON: Record<ItemType, string> = {
  pantry: 'type_pantry.svg',
  freezer: 'type_freezer.svg',
  clothes: 'type_clothes.svg',
  things: 'type_things.svg',
  supplies: 'type_supplies.svg',
}

export const FALLBACK_ICON = 'generic_item.svg'

// Path of the icon for an item: its type (own, else the box's), else the fallback.
export function itemIconPath(item: Pick<ItemRow, 'item_type'>, boxType: ItemType | null): string {
  const type = itemItemType(item, boxType)
  return isItemType(type) ? `/icons/${TYPE_ICON[type]}` : `/icons/${FALLBACK_ICON}`
}

// F23-01: the chosen view is per device, like the add-sheet mode (kk.addMode).
// The storage is passed in so the logic runs without a browser.
export const VIEW_KEY = 'kk.boxView'
export type BoxViewMode = 'list' | 'tiles'

export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function readViewMode(store: KeyValueStore | null): BoxViewMode {
  try {
    return store?.getItem(VIEW_KEY) === 'tiles' ? 'tiles' : 'list'
  } catch {
    return 'list'
  }
}

export function writeViewMode(store: KeyValueStore | null, mode: BoxViewMode): void {
  try {
    store?.setItem(VIEW_KEY, mode)
  } catch {
    // The view still switches for this session when storage is unavailable.
  }
}
