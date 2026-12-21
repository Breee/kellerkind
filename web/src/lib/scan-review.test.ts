import { describe, expect, it } from 'vitest'
import { barcodePresence, productUrl, takeQuantity } from './scan-review'
import type { BoxRow, ItemRow } from '@/replica/types'

const box = { id: 'b1', name: 'Pasta box', location_id: 'room', deleted_at: null } as BoxRow
const item = (id: string, quantity: number, expiry: string | null = null) => ({
  id, box_id: 'b1', barcode: '4006040197225', name: 'Oat milk', quantity, unit: 'pcs', expiry, deleted_at: null,
} as ItemRow)

describe('guided barcode review', () => {
  it('shows household quantities and locations, including empty rows', () => {
    expect(barcodePresence([item('i2', 0, '2027-01-01'), item('i1', 2)], [box], [{ id: 'room', name: 'Cellar', deleted_at: null } as never], [], '4006040197225')).toEqual([
      { item: expect.objectContaining({ id: 'i1' }), box: 'Pasta box', path: 'Cellar' },
      { item: expect.objectContaining({ id: 'i2' }), box: 'Pasta box', path: 'Cellar' },
    ])
    expect(barcodePresence([{ ...item('deleted', 3), deleted_at: 'now' }], [box], [], [], '4006040197225')).toEqual([])
  })

  it('confirms one unit without overtaking later edits or going below zero', () => {
    expect(takeQuantity(item('i1', 2), 2, 'b1', '4006040197225')).toBe(1)
    expect(takeQuantity(item('i1', 3), 2, 'b1', '4006040197225')).toBeNull()
    expect(takeQuantity(item('i1', 0), 0, 'b1', '4006040197225')).toBeNull()
    expect(takeQuantity({ ...item('moved', 2), box_id: 'b2' }, 2, 'b1', '4006040197225')).toBeNull()
    expect(takeQuantity({ ...item('changed', 2), barcode: '12345678' }, 2, 'b1', '4006040197225')).toBeNull()
    expect(takeQuantity({ ...item('kg', 1), unit: 'kg' }, 1, 'b1', '4006040197225')).toBe(0.5)
    expect(takeQuantity({ ...item('g', 100), unit: 'g' }, 100, 'b1', '4006040197225')).toBe(0)
  })

  it('links only the scanned product', () => {
    expect(productUrl('4006040197225')).toBe('https://world.openfoodfacts.org/product/4006040197225')
  })
})
