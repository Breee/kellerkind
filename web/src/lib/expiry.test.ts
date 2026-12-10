import { describe, expect, it } from 'vitest'
import { daysUntil, expiryLevel, formatExpiry, groupExpiry } from './expiry'
import type { ItemRow } from '@/replica/types'

// 12:05 local, deliberately not UTC midnight: a date-only comparison must not
// shift the calendar day for users far east or west of UTC.
const now = new Date(2026, 10, 29, 12, 5, 0)
const item = (name: string, expiry: string | null, id = name): ItemRow => ({
  id, name, expiry, box_id: 'box-1', quantity: 1, unit: 'pcs', barcode: null,
  product_name: null, notes: '', photo_id: null, sort: 0,
  size: '', person: '', season: '', frozen_on: null, kind: '', opened: false, tag: '', item_type: '', compartment: '', icon: '',
  updated_at: '', updated_by: '', server_seq: 0, deleted_at: null,
})

describe('expiry is a local calendar date', () => {
  it('never converts through UTC', () => {
    expect(daysUntil('2026-11-29', now)).toBe(0)
    expect(daysUntil('2026-11-30', now)).toBe(1)
    expect(daysUntil('2026-11-28', now)).toBe(-1)
    expect(daysUntil(null, now)).toBeNull()
    expect(daysUntil('not-a-date', now)).toBeNull()
  })

  it('uses ≤7 days for warning and < today for danger', () => {
    expect(expiryLevel('2026-11-28', now)).toBe('expired')
    expect(expiryLevel('2026-11-29', now)).toBe('warning')
    expect(expiryLevel('2026-12-06', now)).toBe('warning')
    expect(expiryLevel('2026-12-07', now)).toBe('none')
  })

  it('groups expired then soon, sorted by date, and ignores undated items', () => {
    const groups = groupExpiry([
      item('later', '2027-03-01'),
      item('soon-late', '2026-12-06'),
      item('expired-old', '2026-11-20'),
      item('none', null),
      item('expired-new', '2026-11-28'),
      item('soon-early', '2026-11-30'),
    ], now)
    expect(groups.expired.map((entry) => entry.item.name)).toEqual(['expired-old', 'expired-new'])
    expect(groups.soon.map((entry) => entry.item.name)).toEqual(['soon-early', 'soon-late'])
    expect(groups.count).toBe(4)
    expect(groups.soon[0].days).toBe(1)
  })

  it('clearing a date removes the item from both groups', () => {
    const groups = groupExpiry([item('cleared', '2026-11-30'), item('kept', '2026-11-28')], now)
    expect(groups.expired.map((entry) => entry.item.name)).toEqual(['kept'])
    expect(groupExpiry([item('cleared', null)], now).count).toBe(0)
  })

  it('formats the stored day without a UTC shift', () => {
    expect(formatExpiry('2026-11-29', 'de')).toMatch(/29/)
    expect(formatExpiry('2026-11-29', 'en')).toMatch(/29/)
  })
})
