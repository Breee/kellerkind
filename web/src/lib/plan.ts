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
