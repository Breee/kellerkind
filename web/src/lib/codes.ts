import { api } from './api'
import { listRows, writeBatch } from '@/replica/db'
import { notifyLocalWrite, syncNow } from '@/replica/sync'
import { generateCode } from '@/replica/validation'
import type { CodeRow } from '@/replica/types'

// F16-04: a sheet uses unused stock. Online we ask Go to mint the codes and
// pull them into the replica; offline we mint locally and queue an upsert for
// the server to insert later (F09).
export async function ensureStockCodes(count: number): Promise<CodeRow[]> {
  const unused = () => listRows<CodeRow>('code').then((rows) =>
    rows.filter((row) => !row.box_id && !row.retired_at && !row.deleted_at))

  let rows = await unused()
  if (rows.length >= count) return rows.slice(0, count)

  const missing = count - rows.length
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const taken = new Set((await listRows<CodeRow>('code', false)).map((row) => row.code))
    const fresh = new Set<string>()
    while (fresh.size < missing) {
      const code = generateCode()
      if (!taken.has(code)) fresh.add(code)
    }
    await writeBatch([...fresh].map((code) => ({
      entity: 'code' as const, payload: { code, created_at: new Date().toISOString() },
    })))
    await notifyLocalWrite()
  } else {
    await api.post('/codes/batch', { count: missing })
    await syncNow()
    // The first sync may still hold the Web Lock; wait for the pull to bring
    // the newly minted rows into this device's replica.
    for (let attempt = 0; attempt < 20 && rows.length < count; attempt++) {
      await new Promise((done) => setTimeout(done, 250))
      rows = await unused()
      if (rows.length < count) await syncNow()
    }
  }
  rows = await unused()
  return rows.slice(0, count)
}
