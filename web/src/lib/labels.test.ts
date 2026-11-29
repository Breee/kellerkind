import { describe, expect, it } from 'vitest'
import { LAYOUTS, SINGLE_QR_MM, layoutFor, sheetGeometry } from './labels'

describe('label layout maths (F16)', () => {
  it('lays out 24 as 3×8 and 40 as 5×8 on A4', () => {
    expect(LAYOUTS.map((layout) => layout.columns * layout.rows)).toEqual([24, 40])
    expect(layoutFor(24)).toEqual({ count: 24, columns: 3, rows: 8 })
    expect(layoutFor(40)).toEqual({ count: 40, columns: 5, rows: 8 })
    expect(layoutFor(999)).toEqual(LAYOUTS[0])
  })

  it('keeps cells inside the printable area and the QR inside its cell', () => {
    for (const layout of LAYOUTS) {
      const geometry = sheetGeometry(layout)
      expect(geometry.cellWidthMm).toBeCloseTo(194 / layout.columns, 5)
      expect(geometry.cellHeightMm).toBeCloseTo(281 / layout.rows, 5)
      expect(geometry.qrMm).toBeGreaterThanOrEqual(20)
      expect(geometry.qrMm).toBeLessThan(geometry.cellWidthMm)
      expect(geometry.qrMm).toBeLessThan(geometry.cellHeightMm)
    }
    expect(sheetGeometry(LAYOUTS[1]).cellWidthMm).toBeLessThan(40) // 5×8 fits A4
  })

  it('single-label QR is at least 40 mm', () => {
    expect(SINGLE_QR_MM).toBeGreaterThanOrEqual(40)
  })
})
