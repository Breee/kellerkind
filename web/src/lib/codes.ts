import { api } from './api'
import { getLocale } from './i18n'
import { listRows, writeBatch } from '@/replica/db'
import { notifyLocalWrite, syncNow } from '@/replica/sync'
import { generateCode } from '@/replica/validation'
import type { CodeRow } from '@/replica/types'

const unusedCodes = () => listRows<CodeRow>('code').then((rows) =>
  rows.filter((row) => !row.box_id && !row.retired_at && !row.deleted_at))

// F16-04: codes are made when labels are printed. Online we ask Go to mint
// them and pull them into the replica; offline we mint locally and queue an
// upsert for the server to insert later (F09). Returns the new rows.
export async function mintStockCodes(count: number): Promise<CodeRow[]> {
  if (count <= 0) return []
  const before = new Set((await listRows<CodeRow>('code', false)).map((row) => row.code))
  const fresh = async () => (await unusedCodes()).filter((row) => !before.has(row.code))
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const codes = new Set<string>()
    while (codes.size < count) {
      const code = generateCode()
      if (!before.has(code)) codes.add(code)
    }
    await writeBatch([...codes].map((code) => ({
      entity: 'code' as const, payload: { code, created_at: new Date().toISOString() },
    })))
    await notifyLocalWrite()
    return (await fresh()).slice(0, count)
  }
  await api.post('/codes/batch', { count, locale: getLocale() })
  await syncNow()
  // The first sync may still hold the Web Lock; wait for the pull to bring
  // the newly minted rows into this device's replica.
  let rows = await fresh()
  for (let attempt = 0; attempt < 20 && rows.length < count; attempt++) {
    await new Promise((done) => setTimeout(done, 250))
    await syncNow()
    rows = await fresh()
  }
  if (rows.length < count) throw new Error('new codes did not arrive')
  return rows.slice(0, count)
}
