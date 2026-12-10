import { describe, expect, it } from 'vitest'
import { FALLBACK_ICON, TYPE_ICON, itemIconPath, parseQuantity, quantityStep, readViewMode, suggestIcon, tileIconPath, writeViewMode } from './boxview'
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

describe('icon suggestion from the item name (F23-03)', () => {
  it('suggests an icon for known foods, with umlauts and plurals folded', () => {
    expect(suggestIcon('Spaghetti')).toBe('/icons/spaghetti.svg')
    expect(suggestIcon('Basmatireis')).toBe('/icons/rice_bag.svg')
    expect(suggestIcon('Weizenmehl 405')).toBe('/icons/flour_bag.svg')
    expect(suggestIcon('Haferflocken')).toBe('/icons/oats.svg')
    expect(suggestIcon('Käse')).toBe('/icons/cheese.svg')
    expect(suggestIcon('Kase')).toBe('/icons/cheese.svg')
    expect(suggestIcon('Olivenöl')).toBe('/icons/olive_oil.svg')
  })

  it('returns null for an unknown name so the type icon is used', () => {
    expect(suggestIcon('Xylophon')).toBeNull()
    expect(suggestIcon('Eimer')).toBeNull()
    expect(suggestIcon('')).toBeNull()
  })

  it('does not match inside longer words', () => {
    expect(suggestIcon('Kartoffelsalat')).toBe('/icons/potato.svg')
    expect(suggestIcon('Teelicht')).toBeNull()
  })

  it('box type does not change a clear match (no tie here)', () => {
    expect(suggestIcon('Tee', 'pantry')).toBe('/icons/tea_box.svg')
    expect(suggestIcon('Tee', null)).toBe('/icons/tea_box.svg')
    expect(suggestIcon('Eis', 'freezer')).toBe('/icons/ice_cream.svg')
    expect(suggestIcon('Eis', null)).toBe('/icons/ice_cream.svg')
  })

  it('tile icon: name suggestion wins over the type icon', () => {
    expect(tileIconPath({ name: 'Spaghetti', item_type: 'pantry' }, null)).toBe('/icons/spaghetti.svg')
    expect(tileIconPath({ name: 'Xylophon', item_type: 'pantry' }, null)).toBe('/icons/type_pantry.svg')
  })
})

describe('quantity stepper and typed quantity', () => {
  it('steps pieces by 1, kg and l by 0.5, g and ml by 100', () => {
    expect(quantityStep('pcs')).toBe(1)
    expect(quantityStep('pack')).toBe(1)
    expect(quantityStep('kg')).toBe(0.5)
    expect(quantityStep('l')).toBe(0.5)
    expect(quantityStep('g')).toBe(100)
    expect(quantityStep('ml')).toBe(100)
  })

  it('parses German and English decimals, rejects junk', () => {
    expect(parseQuantity('2,5')).toBe(2.5)
    expect(parseQuantity('2.5')).toBe(2.5)
    expect(parseQuantity('0')).toBe(0)
    expect(parseQuantity('')).toBeNull()
    expect(parseQuantity('abc')).toBeNull()
    expect(parseQuantity('-1')).toBeNull()
  })
})

describe('chosen item icon (F23-04)', () => {
  it('a chosen icon wins over the name suggestion and the type icon', () => {
    expect(tileIconPath({ name: 'Spaghetti', item_type: 'pantry', icon: 'cookie' }, null)).toBe('/icons/cookie.svg')
    expect(tileIconPath({ name: 'Spaghetti', item_type: 'pantry', icon: '' }, null)).toBe('/icons/spaghetti.svg')
  })
})
