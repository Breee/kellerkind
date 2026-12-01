import type { BoxRow, LocationRow } from '@/replica/types'

// F19: a plan is a 12 × 12 grid, child locations are blocks on it.
export const PLAN_SIZE = 12

export interface Block { x: number; y: number; w: number; h: number }
export interface Grid { w: number; h: number }
const SQUARE: Grid = { w: PLAN_SIZE, h: PLAN_SIZE }
export const MAX_ROOM = 24

// F19-03: a room has its own size in cells; everything else, and a room without a size, is 12 × 12.
export function gridOf(row: LocationRow | undefined): Grid {
  return row && row.kind === 'room' && row.grid_w > 0 && row.grid_h > 0 ? { w: row.grid_w, h: row.grid_h } : SQUARE
}

// F19-27: a room cannot be smaller than what stands in it.
export function holds(grid: Grid, children: LocationRow[]): boolean {
  return children.every((row) => { const block = blockOf(row); return !block || (block.x + block.w <= grid.w && block.y + block.h <= grid.h) })
}

export function blockOf(row: LocationRow): Block | null {
  return row.plan_w > 0 ? { x: row.plan_x, y: row.plan_y, w: row.plan_w, h: row.plan_h } : null
}

export function overlaps(a: Block, b: Block): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

export function fits(block: Block, id: string, siblings: LocationRow[], grid: Grid = SQUARE): boolean {
  if (block.w < 1 || block.h < 1 || block.x < 0 || block.y < 0) return false
  if (block.x + block.w > grid.w || block.y + block.h > grid.h) return false
  return !siblings.some((row) => {
    const other = row.id === id ? null : blockOf(row)
    return other !== null && overlaps(block, other)
  })
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

// Moves and sizes are clamped to the grid (PoC 07): a finger jumps several cells between two events.
export function moved(start: Block, dx: number, dy: number, grid: Grid = SQUARE): Block {
  return { ...start, x: clamp(start.x + dx, 0, grid.w - start.w), y: clamp(start.y + dy, 0, grid.h - start.h) }
}

// Several blocks move as one: the step is cut so that all of them stay inside the grid (F19-24).
export function movedGroup(blocks: Block[], dx: number, dy: number, grid: Grid = SQUARE): Block[] {
  const x = clamp(dx, -Math.min(...blocks.map((block) => block.x)), grid.w - Math.max(...blocks.map((block) => block.x + block.w)))
  const y = clamp(dy, -Math.min(...blocks.map((block) => block.y)), grid.h - Math.max(...blocks.map((block) => block.y + block.h)))
  return blocks.map((block) => ({ ...block, x: block.x + x, y: block.y + y }))
}

export function resized(start: Block, dx: number, dy: number, grid: Grid = SQUARE): Block {
  return { ...start, w: clamp(start.w + dx, 1, grid.w - start.x), h: clamp(start.h + dy, 1, grid.h - start.y) }
}

// A new block is 2 × 2 at the tapped cell, or smaller if there is not enough room.
export function placeAt(x: number, y: number, id: string, siblings: LocationRow[], grid: Grid = SQUARE): Block | null {
  for (const [w, h] of [[2, 2], [2, 1], [1, 2], [1, 1]]) {
    const block = { x, y, w, h }
    if (fits(block, id, siblings, grid)) return block
  }
  return null
}

export function hasPlan(row: LocationRow): boolean {
  return row.kind === 'room' || row.kind === 'furniture'
}

// F19-19: the boxes of a stack, top first. The box put there last is on top.
export function pile<T extends { id: string; location_id: string | null; placed_at: string; deleted_at: string | null }>(stackId: string, boxes: T[]): T[] {
  return boxes.filter((box) => !box.deleted_at && box.location_id === stackId)
    .sort((a, b) => (b.placed_at ?? '').localeCompare(a.placed_at ?? '') || b.id.localeCompare(a.id))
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
    const parent = locations.find((location) => location.id === row.parent_id && !location.deleted_at)
    if (parent && hasPlan(parent) && blockOf(row)) return { plan: parent.id, block: row.id }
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

type ShelfEntry = { entity: 'location' | 'box'; id?: string; op?: 'delete'; payload: Record<string, unknown> }

// F19-13: the writes that make a shelf exactly cols × rows compartments named in order. Existing compartments keep
// their boxes and take the first cells; compartments that no longer fit are deleted and their boxes go to the shelf itself.
export function shelfEntries(
  shelfId: string, cols: number, rows: number, children: LocationRow[], nameOf: (number: number) => string,
  boxes: { id: string; location_id: string | null; deleted_at: string | null }[] = [], now = '',
): ShelfEntry[] {
  const order = [...children].sort((a, b) => {
    const [first, second] = [blockOf(a), blockOf(b)]
    if (first && second) return first.y - second.y || first.x - second.x
    return first ? -1 : second ? 1 : a.sort - b.sort
  })
  const cells = shelfCells(cols, rows)
  const entries: ShelfEntry[] = []
  for (const row of order.slice(cells.length)) {
    for (const box of boxes) {
      if (box.location_id === row.id && !box.deleted_at) entries.push({ entity: 'box', id: box.id, payload: { location_id: shelfId, placed_at: now } })
    }
    entries.push({ entity: 'location', id: row.id, op: 'delete', payload: {} })
  }
  const kept = order.slice(0, cells.length)
  // Names are unique per shelf: a compartment whose name another one is about to take steps aside first.
  kept.forEach((row, index) => {
    const taken = kept.findIndex((_, at) => at !== index && nameOf(at + 1).toLowerCase() === row.name.toLowerCase())
    if (taken !== -1 && taken < index) entries.push({ entity: 'location', id: row.id, payload: { name: `${row.name} ${row.id.slice(-6)}` } })
  })
  cells.forEach((cell, index) => {
    const fields = { name: nameOf(index + 1), sort: index, plan_x: cell.x, plan_y: cell.y, plan_w: cell.w, plan_h: cell.h }
    const row = kept[index]
    if (!row) { entries.push({ entity: 'location', payload: { ...fields, parent_id: shelfId, kind: 'position' } }); return }
    const now = blockOf(row)
    const same = now && now.x === cell.x && now.y === cell.y && now.w === cell.w && now.h === cell.h && row.name === fields.name && row.sort === index
    if (!same) entries.push({ entity: 'location', id: row.id, payload: fields })
  })
  return entries
}

// The size of a shelf as its compartments show it; null if they are not an even grid.
export function shelfSize(children: LocationRow[]): { cols: number; rows: number } | null {
  const blocks = children.map(blockOf).filter((block): block is Block => block !== null)
  const cols = new Set(blocks.map((block) => block.x)).size
  const rows = new Set(blocks.map((block) => block.y)).size
  return blocks.length > 0 && cols * rows === blocks.length ? { cols, rows } : null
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

// F07-03: deleting a place deletes what is below it; the boxes move up to its parent.
export function removal(id: string, locations: LocationRow[], boxes: BoxRow[]) {
  const ids = withDescendants(id, locations)
  return { places: ids.size - 1, boxes: boxes.filter((box) => !box.deleted_at && box.location_id !== null && ids.has(box.location_id)) }
}

export function removalEntries(id: string, locations: LocationRow[], boxes: BoxRow[], now: string) {
  const ids = withDescendants(id, locations)
  const parent = locations.find((row) => row.id === id)?.parent_id ?? null
  const depth = (row: LocationRow): number => {
    const above = row.parent_id ? locations.find((other) => other.id === row.parent_id) : undefined
    return above ? depth(above) + 1 : 1
  }
  return [
    ...removal(id, locations, boxes).boxes.map((box) => ({ entity: 'box' as const, id: box.id, payload: { location_id: parent, placed_at: parent ? now : '' } })),
    ...locations.filter((row) => ids.has(row.id)).sort((a, b) => depth(b) - depth(a))
      .map((row) => ({ entity: 'location' as const, id: row.id, op: 'delete' as const, payload: {} })),
  ]
}
