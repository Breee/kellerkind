// F16: A4 is 210×297 mm, the sheet has 8 mm margins on every side.
export const LAYOUTS = [
  { count: 24, columns: 3, rows: 8 },
  { count: 40, columns: 5, rows: 8 },
] as const

export type LabelLayout = (typeof LAYOUTS)[number]

export function layoutFor(count: number): LabelLayout {
  return LAYOUTS.find((layout) => layout.count === count) ?? LAYOUTS[0]
}

export function sheetGeometry(layout: LabelLayout) {
  const width = 210 - 16
  const height = 297 - 16
  return {
    cellWidthMm: width / layout.columns,
    cellHeightMm: height / layout.rows,
    // 26 mm QR keeps a quiet zone inside every cell.
    qrMm: Math.min(26, width / layout.columns - 4, height / layout.rows - 8),
  }
}

// A 260 px QR at 96 dpi is ~68.7 mm — comfortably above F16-02's 40 mm.
export const SINGLE_QR_MM = 260 / 96 * 25.4
