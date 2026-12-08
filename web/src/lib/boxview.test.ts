import { describe, expect, it } from 'vitest'
import { FALLBACK_ICON, TYPE_ICON, itemIconPath, readViewMode, writeViewMode } from './boxview'
import { ITEM_TYPES } from './itemtypes'
import type { ItemRow } from '@/replica/types'

const item = (item_type: string): Pick<ItemRow, 'item_type'> => ({ item_type })

describe('box icon view (F23)', () => {
  it('maps every item type to its bundled type icon', () => {
    for (const type of ITEM_TYPES) expect(TYPE_ICON[type]).toBe(`type_${type}.svg`)
  })

  it('uses the item type first, then the box type, then the fallback (F23-03)', () => {
    expect(itemIconPath(item('clothes'), 'pantry')).toBe('/icons/type_clothes.svg')
    expect(itemIconPath(item(''), 'freezer')).toBe('/icons/type_freezer.svg')
    expect(itemIconPath(item('bogus'), null)).toBe(`/icons/${FALLBACK_ICON}`)
    expect(itemIconPath(item(''), null)).toBe(`/icons/${FALLBACK_ICON}`)
  })

  it('remembers the view per device, defaulting to the list', () => {
    const data = new Map<string, string>()
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) } }
    expect(readViewMode(store)).toBe('list')
    writeViewMode(store, 'tiles')
    expect(readViewMode(store)).toBe('tiles')
    writeViewMode(store, 'list')
    expect(readViewMode(store)).toBe('list')
    expect(readViewMode(null)).toBe('list')
  })
})
