import { describe, expect, it } from 'vitest'
import { gridOf, holds, movedGroup, pile, removal, removalEntries, fits, moved, placeAt, planSpot, resized, shelfCells, shelfEntries, shelfSize, stackedBlocks, withDescendants, withShelfLayout } from './plan'
import type { BoxRow, LocationRow } from '@/replica/types'

const row = (id: string, parent: string | null, block = [0, 0, 0, 0]): LocationRow => ({
  id, parent_id: parent, name: id, kind: 'furniture', sort: 0, icon: '',
  plan_x: block[0], plan_y: block[1], plan_w: block[2], plan_h: block[3], grid_w: 0, grid_h: 0,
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

  it('moves a group as one shape and stops it at the grid edge', () => {
    const group = [{ x: 0, y: 0, w: 2, h: 2 }, { x: 8, y: 3, w: 2, h: 2 }]
    expect(movedGroup(group, 5, -1)).toEqual([{ x: 2, y: 0, w: 2, h: 2 }, { x: 10, y: 3, w: 2, h: 2 }])
    expect(movedGroup(group, -1, 9)).toEqual([{ x: 0, y: 7, w: 2, h: 2 }, { x: 8, y: 10, w: 2, h: 2 }])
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

  it('collects descendants', () => {
    expect([...withDescendants('a', all)].sort()).toEqual(['a', 'board'])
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

  it('makes a shelf an even grid named in order; surplus compartments go, their boxes stay in the shelf', () => {
    const name = (number: number) => `Fach ${number}`
    expect(shelfEntries('s', 2, 3, [], name).map((entry) => entry.payload.name)).toEqual(['Fach 1', 'Fach 2', 'Fach 3', 'Fach 4', 'Fach 5', 'Fach 6'])
    const old = [{ ...row('low', 's', [0, 6, 12, 6]), name: 'Fach unten', sort: 1 }, { ...row('top', 's', [0, 0, 12, 6]), name: 'Fach oben' }]
    const grown = shelfEntries('s', 2, 2, old, name)
    expect(grown.map((entry) => entry.id ?? entry.payload.name)).toEqual(['top', 'low', 'Fach 3', 'Fach 4'])
    expect(grown[0].payload).toEqual({ name: 'Fach 1', sort: 0, plan_x: 0, plan_y: 0, plan_w: 6, plan_h: 6 })
    expect(grown[1].payload).toMatchObject({ name: 'Fach 2', plan_x: 6, plan_y: 0 })
    const box = (id: string, at: string) => ({ id, location_id: at, deleted_at: null })
    const shrunk = shelfEntries('s', 1, 1, old, name, [box('b1', 'low'), box('b2', 'top')], 'now')
    expect(shrunk.slice(0, 2)).toEqual([
      { entity: 'box', id: 'b1', payload: { location_id: 's', placed_at: 'now' } },
      { entity: 'location', id: 'low', op: 'delete', payload: {} },
    ])
    expect(shrunk[2]).toMatchObject({ id: 'top', payload: { name: 'Fach 1', plan_w: 12, plan_h: 12 } })
    const done = [{ ...row('a', 's', [0, 0, 12, 6]), name: 'Fach 1' }, { ...row('b', 's', [0, 6, 12, 6]), name: 'Fach 2', sort: 1 }]
    expect(shelfEntries('s', 1, 2, done, name)).toEqual([])
    expect(shelfSize(done)).toEqual({ cols: 1, rows: 2 })
    expect(shelfSize([])).toBeNull()
    const swapped = [{ ...done[0], name: 'Fach 2' }, { ...done[1], name: 'Fach 1' }]
    expect(shelfEntries('s', 1, 2, swapped, name).map((entry) => entry.payload.name)).toEqual([expect.stringMatching(/^Fach 1 /), 'Fach 1', 'Fach 2'])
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

  it('piles boxes with the newest on top; without a time the id decides', () => {
    const box = (id: string, placed_at: string, location_id = 'st', deleted_at: string | null = null) => ({ id, location_id, placed_at, deleted_at }) as BoxRow
    const boxes = [box('a', ''), box('b', '2026-01-02T00:00:00Z'), box('c', '2026-01-03T00:00:00Z'), box('d', ''), box('e', '2026-01-04T00:00:00Z', 'other'), box('f', '2026-01-05T00:00:00Z', 'st', 'x')]
    expect(pile('st', boxes).map((row) => row.id)).toEqual(['c', 'b', 'd', 'a'])
  })

  it('deleting a place moves its boxes to the parent and deletes the places inside, deepest first', () => {
    const rows = [row('room', null), row('shelf', 'room'), row('top', 'shelf'), row('other', 'room')]
    const box = (id: string, location: string) => ({ id, location_id: location, deleted_at: null }) as BoxRow
    const boxes = [box('b1', 'top'), box('b2', 'shelf'), box('b3', 'other')]
    const doomed = removal('shelf', rows, boxes)
    expect([doomed.places, doomed.boxes.map((item) => item.id)]).toEqual([1, ['b1', 'b2']])
    const entries = removalEntries('shelf', rows, boxes, 'now')
    expect(entries.map((entry) => [entry.entity, entry.id, 'op' in entry ? entry.op : 'upsert'])).toEqual([
      ['box', 'b1', 'upsert'], ['box', 'b2', 'upsert'], ['location', 'top', 'delete'], ['location', 'shelf', 'delete'],
    ])
    expect(entries[0].payload).toEqual({ location_id: 'room', placed_at: 'now' })
    expect(removalEntries('room', rows, boxes, 'now')[0].payload).toEqual({ location_id: null, placed_at: '' })
  })

  it('a room has its own grid; it holds its blocks or is refused', () => {
    const room = { ...row('room', null), kind: 'room' as const, grid_w: 6, grid_h: 4 }
    expect(gridOf(room)).toEqual({ w: 6, h: 4 })
    expect(gridOf({ ...room, grid_w: 0 })).toEqual({ w: 12, h: 12 })
    expect(gridOf({ ...room, kind: 'furniture' })).toEqual({ w: 12, h: 12 })
    const shelf = row('shelf', 'room', [4, 2, 2, 2])
    expect(holds({ w: 6, h: 4 }, [shelf, row('loose', 'room')])).toBe(true)
    expect(holds({ w: 5, h: 4 }, [shelf])).toBe(false)
    expect(fits({ x: 5, y: 0, w: 2, h: 1 }, '', [], gridOf(room))).toBe(false)
    expect(placeAt(5, 3, '', [], gridOf(room))).toEqual({ x: 5, y: 3, w: 1, h: 1 })
    expect(movedGroup([{ x: 4, y: 2, w: 2, h: 2 }], 5, 5, gridOf(room))).toEqual([{ x: 4, y: 2, w: 2, h: 2 }])
  })
})
