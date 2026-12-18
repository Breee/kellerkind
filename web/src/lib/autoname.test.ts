import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemRow } from '@/replica/types'
import { LookupError } from './lookup'

vi.mock('./lookup', async (importOriginal) => ({
  ...await importOriginal<typeof import('./lookup')>(),
  lookupBarcode: vi.fn(),
}))
vi.mock('@/replica/db', () => ({ writeEntity: vi.fn() }))

import { lookupBarcode } from './lookup'
import { writeEntity } from '@/replica/db'
import { resolveNames } from './autoname'

const pendingItem = (id: string, barcode: string): ItemRow => ({
  id, barcode, name: barcode, deleted_at: null,
} as ItemRow)

describe('automatic barcode naming', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime('2026-12-18T20:00:00Z')
    vi.stubGlobal('navigator', { onLine: true })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('retries a quota-limited barcode after one minute', async () => {
    const barcode = '4006040197218'
    const item = pendingItem('01TESTQUOTA000000000000000', barcode)
    vi.mocked(lookupBarcode)
      .mockRejectedValueOnce(new LookupError('rate_limited', 'barcode.rateLimited'))
      .mockResolvedValueOnce({ barcode, product_name: 'Hafermilch', brand: '', quantity: '' })

    await resolveNames([item])
    expect(writeEntity).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(60_000)
    await resolveNames([item])

    expect(lookupBarcode).toHaveBeenCalledTimes(2)
    expect(writeEntity).toHaveBeenCalledWith('item', {
      name: 'Hafermilch', product_name: 'Hafermilch',
    }, item.id)
  })
})
