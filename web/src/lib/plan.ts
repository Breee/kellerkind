import type { LocationKind, LocationRow } from '@/replica/types'

// F19: a plan is a 12 × 12 grid, child locations are blocks on it.
export const PLAN_SIZE = 12

export interface Block { x: number; y: number; w: number; h: number }

export function blockOf(row: LocationRow): Block | null {
  return row.plan_w > 0 ? { x: row.plan_x, y: row.plan_y, w: row.plan_w, h: row.plan_h } : null
}

export function overlaps(a: Block, b: Block): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

export function fits(block: Block, id: string, siblings: LocationRow[]): boolean {
  if (block.w < 1 || block.h < 1 || block.x < 0 || block.y < 0) return false
  if (block.x + block.w > PLAN_SIZE || block.y + block.h > PLAN_SIZE) return false
  return !siblings.some((row) => {
    const other = row.id === id ? null : blockOf(row)
    return other !== null && overlaps(block, other)
  })
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

// Moves and sizes are clamped to the grid (PoC 07): a finger jumps several cells between two events.
export function moved(start: Block, dx: number, dy: number): Block {
  return { ...start, x: clamp(start.x + dx, 0, PLAN_SIZE - start.w), y: clamp(start.y + dy, 0, PLAN_SIZE - start.h) }
}

export function resized(start: Block, dx: number, dy: number): Block {
  return { ...start, w: clamp(start.w + dx, 1, PLAN_SIZE - start.x), h: clamp(start.h + dy, 1, PLAN_SIZE - start.y) }
}

// A new block is 2 × 2 at the tapped cell, or smaller if there is not enough room.
export function placeAt(x: number, y: number, id: string, siblings: LocationRow[]): Block | null {
  for (const [w, h] of [[2, 2], [2, 1], [1, 2], [1, 1]]) {
    const block = { x, y, w, h }
    if (fits(block, id, siblings)) return block
  }
  return null
}

export function hasPlan(row: LocationRow): boolean {
  return row.kind !== 'position'
}

export function childKind(kind: LocationKind): LocationKind {
  return kind === 'site' ? 'room' : kind === 'room' ? 'furniture' : 'position'
}

export function withDescendants(id: string, locations: LocationRow[]): Set<string> {
  const ids = new Set([id])
  let grew = true
  while (grew) {
    grew = false
    for (const row of locations) {
      if (!row.deleted_at && row.parent_id && ids.has(row.parent_id) && !ids.has(row.id)) { ids.add(row.id); grew = true }
    }
  }
  return ids
}

// The nearest block for a location: the location itself or the first one above it that is on a plan.
export function planSpot(id: string | null, locations: LocationRow[]): { plan: string; block: string } | null {
  const seen = new Set<string>()
  let cursor = id
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor)
    const row = locations.find((location) => location.id === cursor && !location.deleted_at)
    if (!row) return null
    if (row.parent_id && blockOf(row)) return { plan: row.parent_id, block: row.id }
    cursor = row.parent_id
  }
  return null
}

// F19-12: a shelf of cols × rows compartments fills the whole front plan, numbered left to right, top to bottom.
export function shelfCells(cols: number, rows: number): Block[] {
  const edge = (index: number, count: number) => Math.round((index * PLAN_SIZE) / count)
  const cells: Block[] = []
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      cells.push({ x: edge(col, cols), y: edge(row, rows), w: edge(col + 1, cols) - edge(col, cols), h: edge(row + 1, rows) - edge(row, rows) })
    }
  }
  return cells
}

// The writes that give a shelf its compartments. Existing children keep their place; a cell that is taken is skipped.
export function shelfEntries(
  shelfId: string, cols: number, rows: number, children: LocationRow[], nameOf: (number: number) => string,
): { entity: 'location'; id?: string; payload: Record<string, unknown> }[] {
  const order = [...children].sort((a, b) => {
    const [first, second] = [blockOf(a), blockOf(b)]
    if (first && second) return first.y - second.y || first.x - second.x
    return first ? -1 : second ? 1 : a.sort - b.sort
  })
  const names = new Set(children.map((row) => row.name.toLowerCase()))
  const entries: { entity: 'location'; id?: string; payload: Record<string, unknown> }[] = []
  const cells = shelfCells(cols, rows)
  let number = 0
  cells.forEach((cell, index) => {
    const plan = { plan_x: cell.x, plan_y: cell.y, plan_w: cell.w, plan_h: cell.h }
    const row = order[index]
    if (row) {
      const now = blockOf(row)
      if (!now || now.x !== cell.x || now.y !== cell.y || now.w !== cell.w || now.h !== cell.h) entries.push({ entity: 'location', id: row.id, payload: plan })
      return
    }
    do number += 1; while (names.has(nameOf(number).toLowerCase()))
    entries.push({ entity: 'location', payload: { name: nameOf(number), parent_id: shelfId, kind: 'position', sort: index, ...plan } })
  })
  for (const row of order.slice(cells.length)) {
    if (blockOf(row)) entries.push({ entity: 'location', id: row.id, payload: { plan_x: 0, plan_y: 0, plan_w: 0, plan_h: 0 } })
  }
  return entries
}

// F19-17: compartments of a shelf that has none of them on its plan are stacked top to bottom, in their order.
export function stackedBlocks(shelf: LocationRow, locations: LocationRow[]): Map<string, Block> {
  const children = locations.filter((row) => !row.deleted_at && row.parent_id === shelf.id).sort((a, b) => a.sort - b.sort)
  if (shelf.kind !== 'furniture' || shelf.deleted_at || children.length === 0 || children.length > PLAN_SIZE || children.some((row) => blockOf(row))) return new Map()
  const cells = shelfCells(1, children.length)
  return new Map(children.map((row, index) => [row.id, cells[index]]))
}

export function withShelfLayout(locations: LocationRow[]): LocationRow[] {
  const blocks = new Map<string, Block>()
  for (const row of locations) if (row.kind === 'furniture') for (const [id, block] of stackedBlocks(row, locations)) blocks.set(id, block)
  if (blocks.size === 0) return locations
  return locations.map((row) => {
    const block = blocks.get(row.id)
    return block ? { ...row, plan_x: block.x, plan_y: block.y, plan_w: block.w, plan_h: block.h } : row
  })
}

export function isShelfMap(row: LocationRow, locations: LocationRow[]): boolean {
  return row.kind === 'furniture' && locations.some((child) => !child.deleted_at && child.parent_id === row.id && blockOf(child) !== null)
}
