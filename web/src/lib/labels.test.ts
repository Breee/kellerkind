import { describe, expect, it } from 'vitest'
import {
  MARGIN_MM, PAPERS, PAPER_IDS, SIZES, SIZE_IDS, SINGLE_QR_MM,
  DEFAULT_SHEET_GRID, clampColumns, maxColumns, paginate, rowsPerPage, sheetLayout,
} from './labels'

describe('label layout maths (F16)', () => {
  it('fits the largest grid inside the printable area of every paper', () => {
    for (const paper of PAPER_IDS) {
      for (const size of SIZE_IDS.filter((size) => size !== 'sheet')) {
        expect(maxColumns(paper, size)).toBeGreaterThanOrEqual(1)
        expect(rowsPerPage(paper, size)).toBeGreaterThanOrEqual(1)
        expect(maxColumns(paper, size) * SIZES[size].widthMm).toBeLessThanOrEqual(PAPERS[paper].widthMm - 2 * MARGIN_MM)
        expect(rowsPerPage(paper, size) * SIZES[size].heightMm).toBeLessThanOrEqual(PAPERS[paper].heightMm - 2 * MARGIN_MM)
      }
    }
    expect(maxColumns('a4', 'm')).toBe(5)
    expect(rowsPerPage('a4', 'm')).toBe(6)
  })

  it('clamps labels per row and paginates', () => {
    expect(clampColumns('a4', 'm', 99)).toBe(5)
    expect(clampColumns('a4', 'm', 0)).toBe(1)
    const pages = paginate(Array.from({ length: 40 }, (_, index) => index), 'a4', 'm', 5)
    expect(pages.map((page) => page.length)).toEqual([30, 10])
    expect(paginate([1, 2, 3], 'a4', 'l', 1).map((page) => page.length)).toEqual([3])
    expect(paginate([], 'a4', 'm', 5)).toEqual([])
  })

  it('keeps a quiet zone around the QR', () => {
    for (const size of SIZE_IDS.filter((size) => size !== 'sheet')) expect(SIZES[size].widthMm - SIZES[size].qrMm).toBeGreaterThanOrEqual(8)
  })

  it('lays out the configurable 70×36 A4 sticker sheet as 3×8', () => {
    const grid = { ...DEFAULT_SHEET_GRID }
    const layout = sheetLayout('a4', 'sheet', grid)
    expect(layout).toMatchObject({
      columns: 3, rows: 8, horizontalMm: 0, verticalMm: 4.5, valid: true,
    })
    expect(layout.cell).toMatchObject({ widthMm: 70, heightMm: 36, qrMm: 22 })
    expect(paginate(Array.from({ length: 49 }, (_, index) => index), 'a4', 'sheet', 3, grid).map((page) => page.length)).toEqual([24, 24, 1])
  })

  it('centres a changed sticker grid and rejects overflow', () => {
    const layout = sheetLayout('a4', 'sheet', { widthMm: 60, heightMm: 30, columns: 2, rows: 4 })
    expect(layout).toMatchObject({ horizontalMm: 45, verticalMm: 88.5, valid: true })
    expect(sheetLayout('a4', 'sheet', { widthMm: 70, heightMm: 36, columns: 4, rows: 8 }).valid).toBe(false)
    expect(sheetLayout('a4', 'sheet', { widthMm: 10, heightMm: 10, columns: 0, rows: 8 }).valid).toBe(false)
  })

  it('single-label QR is at least 40 mm', () => {
    expect(SINGLE_QR_MM).toBeGreaterThanOrEqual(40)
  })
})
