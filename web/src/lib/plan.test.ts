import { describe, expect, it } from 'vitest'
import { childKind, fits, moved, placeAt, planSpot, resized, shelfCells, shelfEntries, stackedBlocks, withDescendants, withShelfLayout } from './plan'
import type { LocationRow } from '@/replica/types'

const row = (id: string, parent: string | null, block = [0, 0, 0, 0]): LocationRow => ({
  id, parent_id: parent, name: id, kind: 'furniture', sort: 0,
  plan_x: block[0], plan_y: block[1], plan_w: block[2], plan_h: block[3],
  updated_at: '', updated_by: '', server_seq: 0, deleted_at: null,
})

describe('plan', () => {
  const all = [row('room', null), row('a', 'room', [0, 0, 4, 2]), row('b', 'room', [6, 0, 2, 6]), row('board', 'a'), row('loose', 'room')]

  it('refuses overlap and leaving the grid, ignores the block itself', () => {
    expect(fits({ x: 5, y: 0, w: 2, h: 2 }, 'a', all)).toBe(false)
    expect(fits({ x: 11, y: 0, w: 2, h: 1 }, 'a', all)).toBe(false)
    expect(fits({ x: 1, y: 0, w: 4, h: 2 }, 'a', all)).toBe(true)
  })

  it('clamps moves and sizes to the grid', () => {
    expect(moved({ x: 0, y: 4, w: 5, h: 4 }, 0, 9)).toEqual({ x: 0, y: 8, w: 5, h: 4 })
    expect(moved({ x: 0, y: 0, w: 2, h: 2 }, -3, -3)).toEqual({ x: 0, y: 0, w: 2, h: 2 })
    expect(resized({ x: 8, y: 8, w: 2, h: 2 }, 9, -9)).toEqual({ x: 8, y: 8, w: 4, h: 1 })
  })

  it('places 2 × 2, or smaller when there is no room', () => {
    expect(placeAt(8, 8, 'loose', all)).toEqual({ x: 8, y: 8, w: 2, h: 2 })
    expect(placeAt(5, 0, 'loose', all)).toEqual({ x: 5, y: 0, w: 1, h: 2 })
    expect(placeAt(6, 0, 'loose', all)).toBeNull()
  })

  it('finds the block of a location or of the nearest one above it', () => {
    expect(planSpot('board', all)).toEqual({ plan: 'room', block: 'a' })
    expect(planSpot('loose', all)).toBeNull()
    expect(planSpot(null, all)).toBeNull()
  })

  it('collects descendants and derives the child kind', () => {
    expect([...withDescendants('a', all)].sort()).toEqual(['a', 'board'])
    expect(childKind('site')).toBe('room')
    expect(childKind('furniture')).toBe('position')
  })

  it('lays a shelf out as compartments that fill the grid', () => {
    expect(shelfCells(2, 3)).toEqual([
      { x: 0, y: 0, w: 6, h: 4 }, { x: 6, y: 0, w: 6, h: 4 },
      { x: 0, y: 4, w: 6, h: 4 }, { x: 6, y: 4, w: 6, h: 4 },
      { x: 0, y: 8, w: 6, h: 4 }, { x: 6, y: 8, w: 6, h: 4 },
    ])
    const five = shelfCells(5, 1)
    expect(five.map((cell) => cell.w).reduce((a, b) => a + b)).toBe(12)
    expect(five.every((cell) => cell.w >= 2)).toBe(true)
    expect(shelfCells(12, 12)).toHaveLength(144)
  })

  it('adds only the missing compartments of a shelf', () => {
    const name = (number: number) => `Fach ${number}`
    expect(shelfEntries('s', 2, 3, [], name).map((entry) => entry.payload.name)).toEqual(['Fach 1', 'Fach 2', 'Fach 3', 'Fach 4', 'Fach 5', 'Fach 6'])
    const old = [{ ...row('top', 's', [0, 0, 6, 4]), name: 'Oben' }, { ...row('f4', 's'), name: 'fach 4' }]
    const entries = shelfEntries('s', 2, 3, old, name)
    expect(entries.map((entry) => entry.id ?? entry.payload.name)).toEqual(['f4', 'Fach 1', 'Fach 2', 'Fach 3', 'Fach 5'])
    expect(entries[0].payload).toEqual({ plan_x: 6, plan_y: 0, plan_w: 6, plan_h: 4 })
    expect(shelfEntries('s', 1, 1, [old[0], { ...old[1], plan_w: 2, plan_h: 2, plan_x: 6 }], name).map((entry) => entry.payload.plan_w)).toEqual([12, 0])
    const full = entries.map((entry, index) => ({ ...row(`n${index}`, 's', [entry.payload.plan_x, entry.payload.plan_y, entry.payload.plan_w, entry.payload.plan_h] as number[]), name: String(entry.payload.name ?? 'fach 4') }))
    expect(shelfEntries('s', 2, 3, [old[0], ...full], name)).toEqual([])
  })

  it('stacks the compartments of a shelf that has none on its plan', () => {
    const pos = (id: string, sort: number, block?: number[]): LocationRow => ({ ...row(id, 's', block), kind: 'position', sort })
    const rows = [row('s', null), pos('low', 1), pos('top', 0)]
    const laid = withShelfLayout(rows)
    const at = (id: string) => { const r = laid.find((item) => item.id === id)!; return [r.plan_x, r.plan_y, r.plan_w, r.plan_h] }
    expect(at('top')).toEqual([0, 0, 12, 6])
    expect(at('low')).toEqual([0, 6, 12, 6])
    const placed = [row('s', null), pos('top', 0, [0, 0, 3, 3]), pos('low', 1)]
    expect(stackedBlocks(placed[0], placed).size).toBe(0)
    expect(withShelfLayout(placed)).toBe(placed)
    const many = [row('s', null), ...Array.from({ length: 13 }, (_, index) => pos(`p${index}`, index))]
    expect(stackedBlocks(many[0], many).size).toBe(0)
  })
})
