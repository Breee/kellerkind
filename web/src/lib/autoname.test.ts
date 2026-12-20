import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemRow } from '@/replica/types'
import { LookupError, type ProductLookup } from './lookup'

vi.mock('./lookup', async (importOriginal) => ({
  ...await importOriginal<typeof import('./lookup')>(),
  lookupBarcode: vi.fn(),
}))
vi.mock('@/replica/db', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/replica/db')>(),
  writeEntity: vi.fn(),
  getRow: vi.fn(),
}))

import { lookupBarcode } from './lookup'
import { dbPromise, getRow, writeEntity } from '@/replica/db'
import { resolveNames } from './autoname'

const pendingItem = (id: string, barcode: string): ItemRow => ({
  id, barcode, name: barcode, deleted_at: null,
} as ItemRow)

describe('automatic barcode naming', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-18T20:00:00Z'))
    vi.stubGlobal('navigator', { onLine: true })
    vi.mocked(writeEntity).mockClear()
    vi.mocked(getRow).mockResolvedValue(undefined)
  })
  afterEach(() => {
    vi.restoreAllMocks()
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
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-18T20:01:00Z'))
    vi.mocked(getRow).mockResolvedValue(item)
    await resolveNames([item])
    expect(lookupBarcode).toHaveBeenCalledTimes(2)
    expect(writeEntity).toHaveBeenCalledWith('item', { name: 'Hafermilch', product_name: 'Hafermilch' }, item.id)
  })

  it('retains not-found in durable lookup metadata and suppresses a quick retry', async () => {
    const barcode = '4005708906223'
    const item = pendingItem('01TESTNOTFOUND00000000000', barcode)
    vi.mocked(lookupBarcode).mockRejectedValueOnce(new LookupError('not_found', 'barcode.notFound'))
    await resolveNames([item])
    await expect.poll(async () => (await (await dbPromise).get('meta', `barcode-name:${barcode}`))?.value).toContain('not_found')
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-18T20:01:00Z'))
    await resolveNames([item])
    expect(lookupBarcode).toHaveBeenCalledTimes(1)
  })

  it('does not overwrite a name entered while the lookup is in flight', async () => {
    const item = pendingItem('01TESTRACE000000000000000', '8719992755721')
    let finish!: (product: ProductLookup) => void
    vi.mocked(lookupBarcode).mockReturnValue(new Promise((resolve) => { finish = resolve }))
    vi.mocked(getRow).mockResolvedValue({ ...item, name: 'Mein Name' } as ItemRow)
    const pending = resolveNames([item])
    await vi.waitFor(() => expect(lookupBarcode).toHaveBeenCalledTimes(1))
    finish({ barcode: item.barcode!, product_name: 'Upstream name', brand: '', quantity: '' })
    await pending
    expect(writeEntity).not.toHaveBeenCalled()
  })

  it('treats a successful response without a usable name as not-found', async () => {
    const item = pendingItem('01TESTEMPTY00000000000000', '8719992755400')
    vi.mocked(lookupBarcode).mockResolvedValue({ barcode: item.barcode!, product_name: '', brand: '', quantity: '' })
    await resolveNames([item])
    expect(await (await (await dbPromise).get('meta', `barcode-name:${item.barcode}`))?.value).toContain('not_found')
    expect(writeEntity).not.toHaveBeenCalled()
  })

  it('waits 24 hours before another automatic not-found request', async () => {
    const barcode = '3041690052044'
    const item = pendingItem('01TESTNOTFOUNDTWO00000000', barcode)
    vi.mocked(lookupBarcode).mockRejectedValue(new LookupError('not_found', 'barcode.notFound'))
    await resolveNames([item])
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-19T20:00:00Z'))
    await resolveNames([item])
    expect(lookupBarcode).toHaveBeenCalledTimes(2)
  })

  it('uses a household-known name offline without calling the upstream', async () => {
    const barcode = '6422220721161'
    const item = pendingItem('01TESTHOUSEHOLD00000000000', barcode)
    const known = { ...pendingItem('01TESTKNOWN0000000000000', barcode), name: 'Balea Duschgel', updated_at: '2026-12-18T19:00:00Z' }
    vi.stubGlobal('navigator', { onLine: false })
    vi.mocked(getRow).mockResolvedValue(item)
    await resolveNames([item, known])
    expect(lookupBarcode).not.toHaveBeenCalled()
    expect(writeEntity).toHaveBeenCalledWith('item', { name: 'Balea Duschgel', product_name: 'Balea Duschgel' }, item.id)
  })

  it('does not overwrite a name edited while reading household-known names', async () => {
    const barcode = '8719992755769'
    const item = pendingItem('01TESTHOUSEHOLDRACE000000', barcode)
    const known = { ...pendingItem('01TESTHOUSEHOLDKNOWN00000', barcode), name: 'Hafermilch', updated_at: '2026-12-18T19:00:00Z' }
    vi.stubGlobal('navigator', { onLine: false })
    vi.mocked(getRow).mockResolvedValue({ ...item, name: 'Mein Name' } as ItemRow)
    await resolveNames([item, known])
    expect(writeEntity).not.toHaveBeenCalled()
  })

  it('does not let a lookup failure change a user-entered name', async () => {
    const item = pendingItem('01TESTUSERNAMED00000000000', '4260283483204')
    item.name = 'Luvo Grüner Tee'
    await resolveNames([item])
    expect(lookupBarcode).not.toHaveBeenCalled()
    expect(writeEntity).not.toHaveBeenCalled()
  })
})
