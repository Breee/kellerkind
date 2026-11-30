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
} as const
export type SizeId = keyof typeof SIZES
export const SIZE_IDS = Object.keys(SIZES) as SizeId[]

export const MAX_LABELS = 104

export function maxColumns(paper: PaperId, size: SizeId): number {
  return Math.floor((PAPERS[paper].widthMm - 2 * MARGIN_MM) / SIZES[size].widthMm)
}

export function rowsPerPage(paper: PaperId, size: SizeId): number {
  return Math.floor((PAPERS[paper].heightMm - 2 * MARGIN_MM) / SIZES[size].heightMm)
}

export function clampColumns(paper: PaperId, size: SizeId, columns: number): number {
  return Math.min(Math.max(1, Math.round(columns) || 1), maxColumns(paper, size))
}

export function paginate<T>(labels: T[], paper: PaperId, size: SizeId, columns: number): T[][] {
  const perPage = clampColumns(paper, size, columns) * rowsPerPage(paper, size)
  const pages: T[][] = []
  for (let start = 0; start < labels.length; start += perPage) pages.push(labels.slice(start, start + perPage))
  return pages
}

// A 260 px QR at 96 dpi is ~68.7 mm — comfortably above F16-02's 40 mm.
export const SINGLE_QR_MM = 260 / 96 * 25.4
