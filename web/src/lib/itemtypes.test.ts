import { describe, expect, it } from 'vitest'
import { addMonths, boxItemType, itemItemType, knownProduct, suggestBestBy } from './itemtypes'
import type { ItemRow, SectionRow } from '@/replica/types'

const item = (id: string, name: string, barcode: string | null, updated_at: string, deleted_at: string | null = null) =>
  ({ id, name, barcode, updated_at, deleted_at }) as ItemRow

describe('item types', () => {
  it('takes the type from the section, else from the box, else asks', () => {
    const sections = [{ id: 's1', item_type: 'freezer' }, { id: 's2', item_type: '' }] as SectionRow[]
    expect(boxItemType({ section_id: 's1', item_type: 'things' }, sections)).toBe('freezer')
    expect(boxItemType({ section_id: 's2', item_type: '' }, sections)).toBe('things')
    expect(boxItemType({ section_id: null, item_type: 'clothes' }, sections)).toBe('clothes')
    expect(boxItemType({ section_id: null, item_type: '' }, sections)).toBeNull()
  })

  it('an item keeps its own type, older items follow the box', () => {
    expect(itemItemType({ item_type: 'clothes' }, 'pantry')).toBe('clothes')
    expect(itemItemType({ item_type: '' }, 'pantry')).toBe('pantry')
    expect(itemItemType({ item_type: 'bogus' }, null)).toBeNull()
  })

  it('adds months and stays inside the month', () => {
    expect(addMonths('2026-11-30', 3)).toBe('2027-02-28')
    expect(addMonths('2026-01-15', 6)).toBe('2026-07-15')
  })

  it('suggests a best-by date from the kind', () => {
    expect(suggestBestBy('vegetables', '2026-11-30')).toBe('2027-09-30')
    expect(suggestBestBy('', '2026-11-30')).toBeNull()
  })

  it('remembers a product by barcode, also from deleted items', () => {
    const items = [
      item('a', 'Nutella alt', '3017620422003', '2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z'),
      item('b', 'Nutella', '3017620422003', '2026-06-01T00:00:00Z', '2026-07-01T00:00:00Z'),
      item('c', '3017620422003', '3017620422003', '2026-09-01T00:00:00Z'),
    ]
    expect(knownProduct(items, '3017620422003')).toBe('Nutella')
    expect(knownProduct(items, '4006040197218')).toBeNull()
  })
})
