import { describe, expect, it } from 'vitest'
import {
  MARGIN_MM, PAPERS, PAPER_IDS, SIZES, SIZE_IDS, SINGLE_QR_MM,
  clampColumns, maxColumns, paginate, rowsPerPage,
} from './labels'

describe('label layout maths (F16)', () => {
  it('fits the largest grid inside the printable area of every paper', () => {
    for (const paper of PAPER_IDS) {
      for (const size of SIZE_IDS) {
        expect(maxColumns(paper, size)).toBeGreaterThanOrEqual(1)
        expect(rowsPerPage(paper, size)).toBeGreaterThanOrEqual(1)
        expect(maxColumns(paper, size) * SIZES[size].widthMm).toBeLessThanOrEqual(PAPERS[paper].widthMm - 2 * MARGIN_MM)
        expect(rowsPerPage(paper, size) * SIZES[size].heightMm).toBeLessThanOrEqual(PAPERS[paper].heightMm - 2 * MARGIN_MM)
      }
    }
    expect(maxColumns('a4', 'm')).toBe(5)
    expect(rowsPerPage('a4', 'm')).toBe(6)
  })

  it('keeps a quiet zone around the QR', () => {
    for (const size of SIZE_IDS) expect(SIZES[size].widthMm - SIZES[size].qrMm).toBeGreaterThanOrEqual(8)
  })

  it('clamps labels per row and paginates', () => {
    expect(clampColumns('a4', 'm', 99)).toBe(5)
    expect(clampColumns('a4', 'm', 0)).toBe(1)
    const pages = paginate(Array.from({ length: 40 }, (_, index) => index), 'a4', 'm', 5)
    expect(pages.map((page) => page.length)).toEqual([30, 10])
    expect(paginate([1, 2, 3], 'a4', 'l', 1).map((page) => page.length)).toEqual([3])
    expect(paginate([], 'a4', 'm', 5)).toEqual([])
  })

  it('single-label QR is at least 40 mm', () => {
    expect(SINGLE_QR_MM).toBeGreaterThanOrEqual(40)
  })
})
