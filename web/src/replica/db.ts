// Offline replica. Every local row and its mutation are written in ONE
// IndexedDB transaction, following PoC 01 and ADR 0013. No React here.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { monotonicFactory } from 'ulid'
import type {
  BoxRow, CodeRow, CommonRow, Entity, ItemRow, Mutation, ScanRow, ServerPage,
} from './types'

export const DB_NAME = 'kellerkind-replica'
export const SYSTEM_ACTOR = '00000000000000000000000000'
const ulid = monotonicFactory()

type StoredRow = CommonRow & Record<string, unknown>
interface MetaRow { key: string; value: string | number }
interface Schema extends DBSchema {
  sections: { key: string; value: StoredRow }
  locations: { key: string; value: StoredRow }
  codes: { key: string; value: StoredRow }
  boxes: { key: string; value: StoredRow }
  items: { key: string; value: StoredRow }
  photos: { key: string; value: StoredRow }
  mutations: { key: number; value: Mutation }
  meta: { key: string; value: MetaRow }
  scans: { key: string; value: ScanRow }
  // F13: blobs keyed by SHA-256, separate from the syncable photo rows.
  photoBlobs: { key: string; value: { sha256: string; blob: Blob } }
}

type StoreName = 'sections' | 'locations' | 'codes' | 'boxes' | 'items' | 'photos'
type AnyStore = StoreName | 'mutations' | 'meta' | 'scans' | 'photoBlobs'

export const storeName: Record<Entity, StoreName> = {
  section: 'sections', location: 'locations', code: 'codes',
  box: 'boxes', item: 'items', photo: 'photos',
}

export const dbPromise = openDB<Schema>(DB_NAME, 2, {
  upgrade(db) {
    for (const name of Object.values(storeName)) {
      if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' })
    }
    if (!db.objectStoreNames.contains('mutations')) db.createObjectStore('mutations', { keyPath: 'client_seq' })
    if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' })
    if (!db.objectStoreNames.contains('scans')) db.createObjectStore('scans', { keyPath: 'id' })
    if (!db.objectStoreNames.contains('photoBlobs')) db.createObjectStore('photoBlobs', { keyPath: 'sha256' })
  },
})

let clientId = ''
let cursor = 0
let actorId = SYSTEM_ACTOR
let userId = ''
let switchFrom = ''
let version = 0
const listeners = new Set<() => void>()

export function subscribeReplica(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function getVersion(): number { return version }

function bump(): void {
  version++
  listeners.forEach((fn) => fn())
}

function cachedMe(): { id?: string } {
  try {
    return JSON.parse(localStorage.getItem('kellerkind:me') ?? '{}') as { id?: string }
  } catch {
    return {}
  }
}

export async function initReplica(meId?: string): Promise<void> {
  const db = await dbPromise
  const meta = db.transaction('meta', 'readwrite').objectStore('meta')
  let idRow = await meta.get('client_id')
  if (!idRow) {
    idRow = { key: 'client_id', value: ulid() }
    await meta.put(idRow)
  }
  clientId = String(idRow.value)
  cursor = Number((await db.get('meta', 'cursor'))?.value ?? 0)
  if ((await db.get('meta', 'nextSeq')) === undefined) {
    await db.put('meta', { key: 'nextSeq', value: 1 })
  }
  const me = cachedMe()
  actorId = me.id || SYSTEM_ACTOR
  const storedUser = (await db.get('meta', 'user_id'))?.value
  userId = typeof storedUser === 'string' ? storedUser : ''
  // Switching accounts on one browser needs an explicit wipe (F17-08).
  if (meId && userId && meId !== userId) switchFrom = userId
  if (meId && !switchFrom && !userId) {
    await db.put('meta', { key: 'user_id', value: meId })
    userId = meId
  }
  bump()
}

export async function replicaExists(): Promise<boolean> {
  return Boolean(await (await dbPromise).get('meta', 'client_id'))
}

// F21: tour progress per user. `done` is set by skip or finish and never reset
// except by an explicit replay from Konto.
export interface TourState { done: boolean; step: number }

export async function getTourState(): Promise<TourState> {
  const row = await (await dbPromise).get('meta', 'tour')
  if (typeof row?.value !== 'string') return { done: false, step: 0 }
  try {
    const parsed = JSON.parse(row.value) as Partial<TourState>
    return { done: parsed.done === true, step: Number(parsed.step) || 0 }
  } catch {
    return { done: false, step: 0 }
  }
}

export async function setTourState(state: TourState): Promise<void> {
  await (await dbPromise).put('meta', { key: 'tour', value: JSON.stringify(state) })
  bump()
}

export function getClientId(): string { return clientId }
export function getCursor(): number { return cursor }
export function getActorId(): string { return actorId }
export function getPendingSwitch(): string { return switchFrom }

export async function setCursor(value: number): Promise<void> {
  cursor = value
  await (await dbPromise).put('meta', { key: 'cursor', value })
  bump()
}

export async function listRows<T extends CommonRow>(entity: Entity, liveOnly = true): Promise<T[]> {
  const rows = await (await dbPromise).getAll(storeName[entity]) as unknown as T[]
  return rows
    .filter((row) => !liveOnly || !row.deleted_at)
    .sort((a, b) => {
      const left = a as CommonRow & { sort?: number; name?: string }
      const right = b as CommonRow & { sort?: number; name?: string }
      const bySort = (left.sort ?? 0) - (right.sort ?? 0)
      return bySort || (left.name ?? '').localeCompare(right.name ?? '')
    })
}

export async function getRow<T extends CommonRow>(entity: Entity, id: string): Promise<T | undefined> {
  return (await (await dbPromise).get(storeName[entity], id)) as unknown as T | undefined
}

export async function countRows(entity: Entity): Promise<number> {
  return (await dbPromise).count(storeName[entity])
}

export interface WriteEntry {
  entity: Entity
  id?: string
  payload: Record<string, unknown>
  op?: 'upsert' | 'delete'
}

const defaults: Record<Entity, Record<string, unknown>> = {
  section: { name: '', slug: '', icon: 'package', color: '#64748b', sort: 0, archived_at: null, item_type: 'things' },
  location: { parent_id: null, name: '', kind: 'room', sort: 0, plan_x: 0, plan_y: 0, plan_w: 0, plan_h: 0, icon: '', grid_w: 0, grid_h: 0 },
  code: { code: '', box_id: null, batch_id: null, retired_at: null, created_at: '' },
  box: { name: '', section_id: null, location_id: null, notes: '', photo_id: null, icon: '', item_type: '', placed_at: '', compartments: '[]' },
  item: { box_id: '', name: '', quantity: 1, unit: 'pcs', expiry: null, barcode: null, product_name: null, notes: '', photo_id: null, sort: 0, size: '', person: '', season: '', frozen_on: null, kind: '', opened: false, tag: '', item_type: '', compartment: '', icon: '' },
  photo: { sha256: '', mime: 'image/jpeg', width: 0, height: 0, bytes: 0, local_only: false },
}

// The local write, the box cascade and the queued mutations share one tx.
export async function writeBatch(entries: WriteEntry[]): Promise<string[]> {
  const db = await dbPromise
  const stores = new Set<AnyStore>(entries.map((entry) => storeName[entry.entity]))
  stores.add('mutations')
  stores.add('meta')
  stores.add('items') // box deletes cascade to items in this same transaction
  const tx = db.transaction([...stores], 'readwrite')
  const meta = tx.objectStore('meta')
  const seqRow = await meta.get('nextSeq')
  let seq = Number(seqRow?.value ?? 1)
  const now = new Date().toISOString()
  const ids: string[] = []

  for (const entry of entries) {
    const id = entry.id ?? ulid()
    ids.push(id)
    const store = tx.objectStore(storeName[entry.entity])
    const existing = (await store.get(id)) as StoredRow | undefined
    const op = entry.op ?? 'upsert'
    const row: StoredRow = {
      ...(existing ?? defaults[entry.entity]),
      ...entry.payload,
      id,
      updated_at: now,
      updated_by: actorId,
      server_seq: 0,
      deleted_at: op === 'delete' ? now : null,
    }
    if (entry.entity === 'code' && !row.created_at) row.created_at = now
    await store.put(row)
    // The server validates complete rows, so every mutation carries the full
    // merged entity payload, not just the field the user happened to change.
    const { id: _id, updated_at: _at, updated_by: _by, server_seq: _seq, deleted_at: _deleted, ...payload } = row
    void _id; void _at; void _by; void _seq; void _deleted
    await tx.objectStore('mutations').put({
      client_seq: seq++,
      client_id: clientId,
      entity: entry.entity,
      entity_id: id,
      op,
      payload: payload as Record<string, unknown>,
      occurred_at: now,
    })
    if (entry.entity === 'box' && op === 'delete') {
      // Mirrors deleteRow in internal/inventory/sync.go.
      const items = await tx.objectStore('items').getAll() as unknown as ItemRow[]
      for (const item of items) {
        if (item.box_id !== id || item.deleted_at) continue
        await tx.objectStore('items').put({ ...item, deleted_at: now, updated_at: now })
      }
    }
  }
  await meta.put({ key: 'nextSeq', value: seq })
  await tx.done
  bump()
  return ids
}

export async function writeEntity(
  entity: Entity,
  payload: Record<string, unknown>,
  id?: string,
): Promise<string> {
  return (await writeBatch([{ entity, payload, id }]))[0]
}

export async function deleteEntity(entity: Entity, id: string): Promise<void> {
  await writeBatch([{ entity, id, op: 'delete', payload: {} }])
}

export async function restoreBox(id: string): Promise<void> {
  const box = await getRow<BoxRow>('box', id)
  if (!box?.deleted_at) return
  const items = await listRows<ItemRow>('item', false)
  const revived = items.filter((item) => item.box_id === id && item.deleted_at === box.deleted_at)
  // writeBatch merges the stored row, so an empty payload carries every field.
  await writeBatch([
    { entity: 'box', id, payload: {} },
    ...revived.map((item) => ({ entity: 'item' as const, id: item.id, payload: {} })),
  ])
}

// Pull rows are flat maps with an `entity` key (PageRows in store.go).
export async function applyServerRow(row: ServerPage['rows'][number]): Promise<void> {
  if (!row || typeof row.id !== 'string' || !row.entity) return
  const { entity, ...fields } = row
  const store = storeName[entity as Entity]
  if (!store) return
  await (await dbPromise).put(store, fields as StoredRow)
}

export async function addScan(code: string): Promise<void> {
  const db = await dbPromise
  await db.put('scans', { id: ulid(), code, at: new Date().toISOString() })
  const all = await db.getAll('scans')
  for (const old of all.sort((a, b) => b.at.localeCompare(a.at)).slice(3)) {
    await db.delete('scans', old.id)
  }
  bump()
}

export async function listScans(): Promise<ScanRow[]> {
  return (await dbPromise).getAll('scans')
}

export async function getSyncError(): Promise<string | null> {
  const value = (await (await dbPromise).get('meta', 'sync_error'))?.value
  return typeof value === 'string' ? value : null
}

export async function setSyncError(details: string | null): Promise<void> {
  const db = await dbPromise
  if (details) await db.put('meta', { key: 'sync_error', value: details })
  else await db.delete('meta', 'sync_error')
}

export async function takeUnusedCode(): Promise<CodeRow | undefined> {
  const codes = await listRows<CodeRow>('code')
  return codes.find((code) => !code.box_id && !code.retired_at)
}

export async function confirmUserSwitch(meId: string): Promise<void> {
  const db = await dbPromise
  const tx = db.transaction(
    [...Object.values(storeName), 'mutations', 'scans', 'meta', 'photoBlobs'] as AnyStore[], 'readwrite',
  )
  for (const name of Object.values(storeName)) await tx.objectStore(name).clear()
  await tx.objectStore('mutations').clear()
  await tx.objectStore('scans').clear()
  await tx.objectStore('photoBlobs').clear()
  await tx.objectStore('meta').put({ key: 'client_id', value: ulid() })
  await tx.objectStore('meta').put({ key: 'user_id', value: meId })
  await tx.objectStore('meta').put({ key: 'cursor', value: 0 })
  await tx.objectStore('meta').delete('sync_error')
  await tx.objectStore('meta').put({ key: 'nextSeq', value: 1 })
  await tx.done
  clientId = String((await db.get('meta', 'client_id'))?.value)
  cursor = 0
  switchFrom = ''
  userId = meId
  bump()
}

// F13: blob cache and upload bookkeeping. The blob never travels through the
// mutation queue; only the photo row does.
export async function putPhotoBlob(sha256: string, blob: Blob): Promise<void> {
  await (await dbPromise).put('photoBlobs', { sha256, blob })
  bump()
}

export async function getPhotoBlob(sha256: string): Promise<Blob | undefined> {
  return (await (await dbPromise).get('photoBlobs', sha256))?.blob
}

export async function deletePhotoBlob(sha256: string): Promise<void> {
  await (await dbPromise).delete('photoBlobs', sha256)
  bump()
}

// Called after a successful PUT: the blob is now server-side, so the row and
// any still-queued photo mutation can stop claiming local_only.
export async function markPhotoUploaded(sha256: string): Promise<void> {
  const db = await dbPromise
  const tx = db.transaction(['photos', 'mutations'], 'readwrite')
  const rows = await tx.objectStore('photos').getAll() as unknown as StoredRow[]
  for (const row of rows) {
    if (row.sha256 !== sha256) continue
    await tx.objectStore('photos').put({ ...row, local_only: false })
  }
  const queued = await tx.objectStore('mutations').getAll()
  for (const mutation of queued) {
    if (mutation.entity !== 'photo' || (mutation.payload as { sha256?: string }).sha256 !== sha256) continue
    await tx.objectStore('mutations').put({ ...mutation, payload: { ...mutation.payload, local_only: false } })
  }
  await tx.done
  bump()
}

export function debugStats(): { clientId: string; cursor: number; actorId: string } {
  return { clientId, cursor, actorId }
}

export type ReplicaDB = IDBPDatabase<Schema>
