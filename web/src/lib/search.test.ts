import { describe, expect, it } from 'vitest'
import { normaliseSearch, searchReplica } from './search'
import type { BoxRow, CodeRow, ItemRow, LocationRow } from '@/replica/types'

const base = {
  updated_at: '', updated_by: '', server_seq: 0, deleted_at: null,
}
const box = (id: string, name: string, location_id: string | null = null): BoxRow => ({
  ...base, id, name, section_id: null, location_id, notes: '', photo_id: null, icon: '', item_type: '', placed_at: '', compartments: '[]',
})
const item = (id: string, name: string, box_id: string, extra: Partial<ItemRow> = {}): ItemRow => ({
  ...base, id, name, box_id, quantity: 1, unit: 'pcs', expiry: null, barcode: null,
  product_name: null, notes: '', photo_id: null, sort: 0,
  size: '', person: '', season: '', frozen_on: null, kind: '', opened: false, tag: '', item_type: '', compartment: '', icon: '', ...extra,
})
const code = (id: string, value: string, box_id: string): CodeRow => ({
  ...base, id, code: value, box_id, batch_id: null, retired_at: null, created_at: '',
})
const location = (id: string, name: string, parent_id: string | null): LocationRow => ({
  ...base, id, name, parent_id, kind: 'room', sort: 0, icon: '', plan_x: 0, plan_y: 0, plan_w: 0, plan_h: 0, grid_w: 0, grid_h: 0,
})

describe('search normalisation and grouping', () => {
  it('ignores case, diacritics and surrounding spaces', () => {
    expect(normaliseSearch('  ÖL  ')).toBe('ol')
    expect(normaliseSearch('Öl')).toBe(normaliseSearch('öl'))
    expect(normaliseSearch('   ')).toBe('')
  })

  it('finds items across name, notes, barcode and product name, grouped by kind', () => {
    const boxes = [box('b1', 'Vorräte', 'l2'), box('b2', 'Keller')]
    const items = [
      item('i1', 'Öl', 'b1'),
      item('i2', 'Senf', 'b1', { notes: 'für Bratwurst' }),
      item('i3', 'Hafermilch', 'b2', { barcode: '4006040197218' }),
      item('i4', 'Tomaten', 'b2', { product_name: 'Passierte Tomaten' }),
      item('i5', 'Gelöscht', 'b1', { deleted_at: '2026-01-01T00:00:00Z' }),
    ]
    const codes = [code('c1', '7K3M9QX2AB', 'b1')]
    const locations = [location('l1', 'Haus', null), location('l2', 'Regal', 'l1')]
    const find = (query: string) => searchReplica(query, items, boxes, codes, locations)

    expect(find('öl').items.map((result) => result.name)).toEqual(['Öl'])
    expect(find('ÖL').items.map((result) => result.name)).toEqual(['Öl'])
    expect(find('bratwurst').items.map((result) => result.name)).toEqual(['Senf'])
    expect(find('4006040197218').items.map((result) => result.name)).toEqual(['Hafermilch'])
    expect(find('passierte').items.map((result) => result.name)).toEqual(['Tomaten'])
    expect(find('gelöscht').items).toHaveLength(0)
    expect(find('7k3m9qx2ab').boxes.map((result) => result.name)).toEqual(['Vorräte'])
    expect(find('öl').boxes).toHaveLength(0)
    expect(find('   ').items).toHaveLength(0)
    expect(find('Öl').items[0].location).toBe('Haus / Regal')
  })

  it('never returns tombstones or hidden boxes', () => {
    const boxes = [box('b1', 'Live'), box('b2', 'Weg', null)]
    boxes[1].deleted_at = '2026-01-01T00:00:00Z'
    const result = searchReplica('weg', [], boxes, [], [])
    expect(result.boxes).toHaveLength(0)
  })
})

describe('fuzzy search (F15-06)', () => {
  const boxes = [box('b1', 'Keller'), box('b2', 'Dachboden')]
  const items = [
    item('i1', 'Kichererbsen', 'b1'),
    item('i2', 'Hafermilch', 'b1'),
    item('i3', 'Campingkocher', 'b2'),
    item('i4', 'Stirnlampe', 'b2'),
    item('i5', 'Eier', 'b1'),
    item('i6', 'Olivenöl', 'b1'),
    item('i7', 'Spülmittel', 'b1'),
  ]
  const find = (query: string) => searchReplica(query, items, boxes, [], []).items.map((result) => result.name)

  it('finds a typo', () => {
    expect(find('Kichrebsen')).toEqual(['Kichererbsen'])
    expect(find('Campingkocer')).toEqual(['Campingkocher'])
  })

  it('finds plurals and word-order compounds', () => {
    expect(find('Ei')).toEqual(['Eier'])
    expect(find('Milch Hafer')).toEqual(['Hafermilch'])
    expect(find('Stirn Lampe')).toEqual(['Stirnlampe'])
  })

  it('folds umlauts both ways', () => {
    expect(find('Oel')).toEqual(['Olivenöl'])
    expect(find('spuelmittel')).toEqual(['Spülmittel'])
  })

  it('keeps exact hits first and does not match unrelated words', () => {
    expect(find('Eier')[0]).toBe('Eier')
    expect(find('Kühlschrank')).toEqual([])
  })
})

describe('approximate hits (F15-06)', () => {
  it('marks typo hits as approximate and exact hits as not', () => {
    const boxes = [box('b1', 'Keller')]
    const items = [item('i1', 'Kichererbsen', 'b1'), item('i2', 'Kichererbsen Dose', 'b1')]
    const exact = searchReplica('Kichererbsen', items, boxes, [], []).items
    expect(exact.every((result) => result.approximate === false)).toBe(true)
    const typo = searchReplica('Kichrebsen', items, boxes, [], []).items
    expect(typo.length).toBeGreaterThan(0)
    expect(typo.every((result) => result.approximate === true)).toBe(true)
  })
})
