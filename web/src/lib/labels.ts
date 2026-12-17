// F16: a label has a fixed physical size. Paper, labels per row and count only
// decide how many labels land on how many pages, never how big a label is.
export const MARGIN_MM = 8

export const PAPERS = {
  a4: { widthMm: 210, heightMm: 297 },
  a5: { widthMm: 148, heightMm: 210 },
  letter: { widthMm: 215.9, heightMm: 279.4 },
} as const
export type PaperId = keyof typeof PAPERS
export const PAPER_IDS = Object.keys(PAPERS) as PaperId[]

// Cell = QR + 4 mm white quiet zone on each side; below it the code line and
// one caption line.
export const SIZES = {
  s: { qrMm: 20, widthMm: 28, heightMm: 36 },
  m: { qrMm: 30, widthMm: 38, heightMm: 46 },
  l: { qrMm: 45, widthMm: 53, heightMm: 61 },
  sheet: { qrMm: 26, widthMm: 70, heightMm: 36 },
} as const
export type SizeId = keyof typeof SIZES
export const SIZE_IDS = Object.keys(SIZES) as SizeId[]
export type SheetGrid = { widthMm: number; heightMm: number; columns: number; rows: number }
export const DEFAULT_SHEET_GRID: SheetGrid = { widthMm: 70, heightMm: 36, columns: 3, rows: 8 }

// Width/height are the editable sheet settings; qrMm and grid margins derive
// from them and never leak into the other size presets.
function customCell(grid: SheetGrid) {
  const qrMm = Math.min(26, grid.widthMm - 8, grid.heightMm - 14)
  return { ...grid, qrMm: Number.isFinite(qrMm) ? qrMm : 0 }
}
function validCustomGrid(grid: SheetGrid, paper: PaperId): boolean {
  return [grid.widthMm, grid.heightMm, grid.columns, grid.rows].every(Number.isFinite)
    && grid.widthMm >= 10 && grid.widthMm <= 100 && grid.heightMm >= 15 && grid.heightMm <= 100
    && grid.columns >= 1 && grid.columns <= 10 && grid.rows >= 1 && grid.rows <= 20
    && Number.isInteger(grid.columns) && Number.isInteger(grid.rows)
    && customCell(grid).qrMm >= 2
    && grid.columns * grid.widthMm <= PAPERS[paper].widthMm
    && grid.rows * grid.heightMm <= PAPERS[paper].heightMm
}

export const MAX_LABELS = 104

export function sheetLayout(paper: PaperId, size: SizeId, grid: SheetGrid = DEFAULT_SHEET_GRID, columns = maxColumns(paper, size)) {
  const cell = size === 'sheet' ? customCell(grid) : SIZES[size]
  const columnCount = size === 'sheet' ? grid.columns : clampColumns(paper, size, columns)
  const rows = size === 'sheet' ? grid.rows : rowsPerPage(paper, size)
  const valid = size === 'sheet' ? validCustomGrid(grid, paper) : true
  return {
    cell,
    columns: valid ? columnCount : 1,
    rows: valid ? rows : 1,
    horizontalMm: valid ? Math.max(0, (PAPERS[paper].widthMm - columnCount * cell.widthMm) / 2) : MARGIN_MM,
    verticalMm: valid ? Math.max(0, (PAPERS[paper].heightMm - rows * cell.heightMm) / 2) : MARGIN_MM,
    valid,
  }
}

export function maxColumns(paper: PaperId, size: SizeId): number {
  return Math.floor((PAPERS[paper].widthMm - 2 * MARGIN_MM) / SIZES[size].widthMm)
}

export function rowsPerPage(paper: PaperId, size: SizeId): number {
  return Math.floor((PAPERS[paper].heightMm - 2 * MARGIN_MM) / SIZES[size].heightMm)
}

export function clampColumns(paper: PaperId, size: SizeId, columns: number): number {
  return Math.min(Math.max(1, Math.round(columns) || 1), maxColumns(paper, size))
}

export function paginate<T>(labels: T[], paper: PaperId, size: SizeId, columns: number, grid: SheetGrid = DEFAULT_SHEET_GRID): T[][] {
  const layout = sheetLayout(paper, size, grid, columns)
  const perPage = layout.columns * layout.rows
  const pages: T[][] = []
  for (let start = 0; start < labels.length; start += perPage) pages.push(labels.slice(start, start + perPage))
  return pages
}

// A 260 px QR at 96 dpi is ~68.7 mm — comfortably above F16-02's 40 mm.
export const SINGLE_QR_MM = 260 / 96 * 25.4
