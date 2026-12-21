// Offline replica. Every local row and its mutation are written in ONE
// IndexedDB transaction, following PoC 01 and ADR 0013. No React here.
import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb'
import { monotonicFactory } from 'ulid'
import type {
  BoxRow, CodeRow, CommonRow, Entity, ItemRow, Mutation, PushConflict, ScanRow, ServerPage, ServerSnapshot,
} from './types'

export const DB_NAME = 'kellerkind-replica'
export const SYSTEM_ACTOR = '00000000000000000000000000'
const ulid = monotonicFactory()

type StoredRow = CommonRow & Record<string, unknown>
interface MetaRow { key: string; value: string | number }
interface BaseRow { key: string; entity: Entity; row: StoredRow }
export interface PhotoFailure {
  id: string
  sha256: string
  kind: 'upload' | 'missing_blob'
  message: string
  requestId?: string
  status?: number
  code?: string
  at: string
}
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
  photoFailures: { key: string; value: PhotoFailure }
  serverRows: { key: string; value: BaseRow }
}

type StoreName = 'sections' | 'locations' | 'codes' | 'boxes' | 'items' | 'photos'
type AnyStore = StoreName | 'mutations' | 'meta' | 'scans' | 'photoBlobs' | 'photoFailures' | 'serverRows'

export const storeName: Record<Entity, StoreName> = {
  section: 'sections', location: 'locations', code: 'codes',
  box: 'boxes', item: 'items', photo: 'photos',
}

export const dbPromise = openDB<Schema>(DB_NAME, 4, {
  upgrade(db) {
    for (const name of Object.values(storeName)) {
      if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' })
    }
    if (!db.objectStoreNames.contains('mutations')) db.createObjectStore('mutations', { keyPath: 'client_seq' })
    if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' })
    if (!db.objectStoreNames.contains('scans')) db.createObjectStore('scans', { keyPath: 'id' })
    if (!db.objectStoreNames.contains('photoBlobs')) db.createObjectStore('photoBlobs', { keyPath: 'sha256' })
    if (!db.objectStoreNames.contains('photoFailures')) db.createObjectStore('photoFailures', { keyPath: 'id' })
    if (!db.objectStoreNames.contains('serverRows')) db.createObjectStore('serverRows', { keyPath: 'key' })
  },
})

let clientId = ''
let cursor = 0
let actorId = SYSTEM_ACTOR
let userId = ''
let switchFrom = ''
let version = 0
const listeners = new Set<() => void>()
const replicaEvents = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('kellerkind-replica-events')
replicaEvents?.addEventListener('message', (event) => {
  if (event.data?.type === 'rows-changed') bump()
})
export function subscribeReplica(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function getVersion(): number { return version }

function bump(): void {
  version++
  listeners.forEach((fn) => fn())
}

function publishRows(): void {
  bump()
  // IndexedDB commits are shared, but each tab has its own hook subscriptions.
  // A pull in one tab must refresh the open sheets in the other tabs as well.
  replicaEvents?.postMessage({ type: 'rows-changed' })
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

// Used by tests to mimic another tab's in-memory view of the same database.
export function reloadCursor(value: number): void { cursor = value }

async function durableCursor(tx: SyncTransaction): Promise<number> {
  const stored = Number((await tx.objectStore('meta').get('cursor'))?.value ?? 0)
  cursor = Math.max(cursor, stored)
  return cursor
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
    // An explicit new edit supersedes a rejected mutation for this entity.
    for (const queued of await tx.objectStore('mutations').getAll()) {
      if (queued.entity === entry.entity && queued.entity_id === id && queued.rejected_reason) {
        await tx.objectStore('mutations').delete(queued.client_seq)
      }
    }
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
      // Mirrors deleteRow in internal/inventory/sync.go. Box deletion also
      // resolves its local item edits: those items are intentionally gone.
      const items = await tx.objectStore('items').getAll() as unknown as ItemRow[]
      for (const item of items) {
        if (item.box_id !== id || item.deleted_at) continue
        for (const queued of await tx.objectStore('mutations').getAll()) {
          if (queued.entity === 'item' && queued.entity_id === item.id) {
            await tx.objectStore('mutations').delete(queued.client_seq)
          }
        }
        await tx.objectStore('items').put({ ...item, deleted_at: now, updated_at: now, updated_by: actorId })
      }
    }
  }
  await meta.put({ key: 'nextSeq', value: seq })
  await tx.done
  publishRows()
  return ids
}

export async function writeEntity(
  entity: Entity,
  payload: Record<string, unknown>,
  id?: string,
): Promise<string> {
  return (await writeBatch([{ entity, payload, id }]))[0]
}

// Cellar-Shopping confirmation: validate and write in one transaction. A remote
// projection or local edit between review and confirmation rejects the write.
export async function writeItemRevision(id: string, updatedAt: string, payload: { quantity: number }): Promise<string | null> {
  const db = await dbPromise
  const tx = db.transaction(['items', 'mutations', 'meta'], 'readwrite')
  const store = tx.objectStore('items')
  const existing = await store.get(id) as StoredRow | undefined
  if (!existing || existing.updated_at !== updatedAt) { await tx.abort(); return null }
  const seq = Number((await tx.objectStore('meta').get('nextSeq'))?.value ?? 1)
  const now = new Date().toISOString()
  const row: StoredRow = { ...existing, ...payload, updated_at: now, updated_by: actorId, server_seq: 0 }
  await store.put(row)
  // An explicit new edit supersedes a rejected mutation for this entity.
  for (const queued of await tx.objectStore('mutations').getAll()) {
    if (queued.entity === 'item' && queued.entity_id === id && queued.rejected_reason) {
      await tx.objectStore('mutations').delete(queued.client_seq)
    }
  }
  const { id: _id, updated_at: _at, updated_by: _by, server_seq: _seq, deleted_at: _deleted, ...mutation } = row
  void _id; void _at; void _by; void _seq; void _deleted
  await tx.objectStore('mutations').put({ client_seq: seq, client_id: clientId, entity: 'item', entity_id: id, op: 'upsert', payload: mutation, occurred_at: now })
  await tx.objectStore('meta').put({ key: 'nextSeq', value: seq + 1 })
  await tx.done
  publishRows()
  return now
}

export async function deleteEntity(entity: Entity, id: string): Promise<void> {
  await writeBatch([{ entity, id, op: 'delete', payload: {} }])
}

export async function restoreBox(id: string): Promise<void> {
  const box = await getRow<BoxRow>('box', id)
  if (!box?.deleted_at) return
  const items = await listRows<ItemRow>('item', false)
  const queuedDeletes = new Set((await (await dbPromise).getAll('mutations'))
    .filter((mutation) => mutation.entity === 'item' && mutation.op === 'delete')
    .map((mutation) => mutation.entity_id))
  const revived = items.filter((item) => item.box_id === id && item.deleted_at === box.deleted_at && !queuedDeletes.has(item.id))
  // writeBatch merges the stored row, so an empty payload carries every field.
  await writeBatch([
    { entity: 'box', id, payload: {} },
    ...revived.map((item) => ({ entity: 'item' as const, id: item.id, payload: {} })),
  ])
}

// Pull rows are flat maps with an `entity` key (PageRows in store.go).
type ServerRow = ServerPage['rows'][number]
type SyncTransaction = IDBPTransaction<Schema, AnyStore[], 'readwrite'>
const syncStores = [...Object.values(storeName), 'serverRows', 'mutations', 'meta'] as AnyStore[]

function splitRow(row: ServerRow): { entity: Entity; key: string; fields: StoredRow } {
  if (!row || typeof row.id !== 'string' || !(row.entity in storeName)) throw new Error('Invalid server row')
  const { entity, ...fields } = row
  return { entity, key: `${entity}:${row.id}`, fields: fields as StoredRow }
}

function localRow(row: StoredRow, mutation: Mutation): StoredRow {
  const now = mutation.occurred_at
  return {
    ...row, ...mutation.payload, id: mutation.entity_id,
    updated_at: now, updated_by: actorId, server_seq: 0,
    deleted_at: mutation.op === 'delete' ? now : null,
  }
}

async function project(
  tx: SyncTransaction, key: string, base: StoredRow | undefined,
  visible?: StoredRow,
): Promise<void> {
  const [entity, id] = key.split(':') as [Entity, string]
  const allMutations = await tx.objectStore('mutations').getAll()
  const mutations = allMutations
    .filter((mutation) => `${mutation.entity}:${mutation.entity_id}` === key)
    .sort((a, b) => a.client_seq - b.client_seq)
  let row = base ?? visible
  for (const mutation of mutations) row = localRow(row ?? defaults[entity] as StoredRow, mutation)
  if (entity === 'item' && row) {
    // A queued box delete cascades to its visible items just as the server
    // does. Reproject only when an incoming row could change membership or
    // deletion state; this also survives a complete snapshot repair.
    const boxId = row.box_id
    const latestBoxMutation = allMutations
      .filter((mutation) => mutation.entity === 'box' && mutation.entity_id === boxId)
      .sort((a, b) => a.client_seq - b.client_seq)
      .at(-1)
    if (latestBoxMutation?.op === 'delete') row = { ...row, deleted_at: row.deleted_at ?? latestBoxMutation.occurred_at, updated_at: latestBoxMutation.occurred_at, updated_by: actorId }
    // A rejected edit of an item in a remotely deleted box must not make the
    // item live again. A local restore remains a deliberate queued exception.
    if (latestBoxMutation?.op !== 'upsert') {
      const baseBox = (await tx.objectStore('serverRows').get(`box:${boxId}`))?.row as StoredRow | undefined
      if (baseBox?.deleted_at) row = { ...row, deleted_at: baseBox.deleted_at }
    }
  }
  if (row) await tx.objectStore(storeName[entity]).put({ ...row, id })
  else await tx.objectStore(storeName[entity]).delete(id)
}

// Base, visible projection and read cursor are one durable unit. Read the queue
// inside this transaction so a concurrent local write cannot be overwritten.
export async function commitPullPage(page: ServerPage): Promise<void> {
  if (!Array.isArray(page.rows) || typeof page.more !== 'boolean' || !Number.isInteger(page.cursor)) throw new Error('Invalid pull page')
  const db = await dbPromise
  const tx = db.transaction(syncStores, 'readwrite')
  const previous = await durableCursor(tx)
  // A different tab can advance the durable cursor before this response is
  // applied. Its base rows still need projection into this shared replica.
  const parsed = page.rows.map(splitRow)
  let pagePrevious = 0
  for (const row of parsed) {
    if (row.fields.server_seq <= pagePrevious || row.fields.server_seq > page.cursor) throw new Error('Invalid pull ordering')
    pagePrevious = row.fields.server_seq
  }
  const fresh = parsed.filter((row) => row.fields.server_seq > previous)
  if (page.more && fresh.length === 0) throw new Error('Invalid pull progress')
  if (page.cursor > previous && fresh.at(-1)?.fields.server_seq !== page.cursor) throw new Error('Invalid pull cursor')
  for (const row of parsed) {
    const previousBase = await tx.objectStore('serverRows').get(row.key)
    if (previousBase && previousBase.row.server_seq > row.fields.server_seq) continue
    await tx.objectStore('serverRows').put({ key: row.key, entity: row.entity, row: row.fields })
    // Apply a response's base even if another tab already advanced the cursor:
    // a shared cursor does not mean this tab has projected that remote row.
    await project(tx, row.key, row.fields)
  }
  for (const row of fresh.filter((row) => row.entity === 'box')) {
    const items = await tx.objectStore('items').getAll() as unknown as ItemRow[]
    for (const item of items.filter((item) => item.box_id === row.fields.id)) {
      const key = `item:${item.id}`
      await project(tx, key, (await tx.objectStore('serverRows').get(key))?.row)
    }
  }
  const next = Math.max(previous, page.cursor)
  await tx.objectStore('meta').put({ key: 'cursor', value: next })
  await tx.done
  cursor = next
  publishRows()
}

// Existing push clients could acknowledge unread remote rows. Repair from one
// complete server snapshot; no live state changes before this transaction.
export async function commitSnapshot(snapshot: ServerSnapshot): Promise<void> {
  if (!Array.isArray(snapshot.rows) || !Number.isInteger(snapshot.read_through) || snapshot.read_through < 0) throw new Error('Invalid snapshot')
  const parsed = snapshot.rows.map(splitRow)
  const keys = new Set<string>()
  for (const row of parsed) {
    if (keys.has(row.key) || row.fields.server_seq > snapshot.read_through) throw new Error('Invalid snapshot rows')
    keys.add(row.key)
  }
  const db = await dbPromise
  const tx = db.transaction(syncStores, 'readwrite')
  const previousKeys = new Set((await tx.objectStore('serverRows').getAll()).map((row) => row.key))
  // Pre-upgrade acknowledged rows have no serverRows entry. A complete snapshot
  // must remove them too, unless a queued local mutation keeps them visible.
  for (const [entity, store] of Object.entries(storeName)) {
    for (const id of await tx.objectStore(store).getAllKeys()) previousKeys.add(`${entity}:${id}`)
  }
  for (const key of previousKeys) if (!keys.has(key)) await project(tx, key, undefined)
  await tx.objectStore('serverRows').clear()
  // Project only after the complete base is present: item visibility depends
  // on its box regardless of snapshot row order.
  for (const row of parsed) await tx.objectStore('serverRows').put({ key: row.key, entity: row.entity, row: row.fields })
  for (const row of parsed) await project(tx, row.key, row.fields)
  const next = Math.max(await durableCursor(tx), snapshot.read_through)
  await tx.objectStore('meta').put({ key: 'cursor', value: next })
  await tx.objectStore('meta').put({ key: 'reconciled-v1', value: 'done' })
  await tx.done
  cursor = next
  publishRows()
}

export async function reconciliationDone(): Promise<boolean> {
  return (await (await dbPromise).get('meta', 'reconciled-v1'))?.value === 'done'
}

export interface PushResult { applied: number[]; conflicts: PushConflict[] }

export async function applyPushOutcomes(batch: Mutation[], response: PushResult): Promise<void> {
  if (!Array.isArray(response.applied) || !Array.isArray(response.conflicts)) throw new Error('Invalid push response')
  const outcomes = new Map<number, PushConflict | null>(response.applied.map((seq) => [seq, null]))
  for (const conflict of response.conflicts) {
    if (outcomes.has(conflict.client_seq)) throw new Error('Duplicate push outcome')
    outcomes.set(conflict.client_seq, conflict)
  }
  if (outcomes.size !== batch.length || response.applied.length + response.conflicts.length !== batch.length || batch.some((mutation) => !outcomes.has(mutation.client_seq))) throw new Error('Incomplete push response')
  const db = await dbPromise
  const tx = db.transaction(syncStores, 'readwrite')
  for (const mutation of batch) {
    const conflict = outcomes.get(mutation.client_seq)
    if (conflict && conflict.reason !== 'lww') {
      const current = await tx.objectStore('mutations').get(mutation.client_seq)
      if (current) await tx.objectStore('mutations').put({ ...current, rejected_reason: conflict.reason, rejected_message: conflict.message || conflict.reason })
      continue
    }
    // The visible working copy already contains this and any later intent.
    // Keep it until the corresponding authoritative pulled row arrives.
    await tx.objectStore('mutations').delete(mutation.client_seq)
  }
  // The winning row may already have been pulled while this edit was queued.
  // Reproject after removing all outcomes so an empty next pull cannot leave V != B.
  for (const mutation of batch) {
    const conflict = outcomes.get(mutation.client_seq)
    if (conflict && conflict.reason === 'lww') {
      const key = `${mutation.entity}:${mutation.entity_id}`
      const base = (await tx.objectStore('serverRows').get(key))?.row
      // Without a downloaded base, the subsequent pull supplies the winner.
      if (base) await project(tx, key, base)
    }
  }
  await tx.done
  bump()
}

export async function retryRejected(clientSeq: number): Promise<void> {
  const mutation = await (await dbPromise).get('mutations', clientSeq)
  if (!mutation?.rejected_reason) return
  const { rejected_reason: _reason, rejected_message: _message, ...pending } = mutation
  void _reason; void _message
  await (await dbPromise).put('mutations', pending)
  bump()
}

export async function discardRejected(clientSeq: number): Promise<void> {
  const db = await dbPromise
  const tx = db.transaction(syncStores, 'readwrite')
  const mutation = await tx.objectStore('mutations').get(clientSeq)
  if (!mutation?.rejected_reason) { await tx.done; return }
  const key = `${mutation.entity}:${mutation.entity_id}`
  await tx.objectStore('mutations').delete(clientSeq)
  await project(tx, key, (await tx.objectStore('serverRows').get(key))?.row)
  await tx.done
  bump()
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
    [...Object.values(storeName), 'mutations', 'scans', 'meta', 'photoBlobs', 'photoFailures', 'serverRows'] as AnyStore[], 'readwrite',
  )
  for (const name of Object.values(storeName)) await tx.objectStore(name).clear()
  await tx.objectStore('mutations').clear()
  await tx.objectStore('scans').clear()
  await tx.objectStore('photoBlobs').clear()
  await tx.objectStore('photoFailures').clear()
  await tx.objectStore('serverRows').clear()
  await tx.objectStore('meta').put({ key: 'client_id', value: ulid() })
  await tx.objectStore('meta').put({ key: 'user_id', value: meId })
  await tx.objectStore('meta').put({ key: 'cursor', value: 0 })
  await tx.objectStore('meta').delete('sync_error')
  await tx.objectStore('meta').delete('reconciled-v1')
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
export async function markPhotoUploaded(id: string, sha256: string): Promise<boolean> {
  const db = await dbPromise
  const tx = db.transaction(['photos', 'mutations', 'photoFailures'], 'readwrite')
  const row = await tx.objectStore('photos').get(id)
  // An older response must not mark a replacement with different bytes uploaded.
  if (row?.sha256 !== sha256) {
    await tx.done
    return false
  }
  await tx.objectStore('photos').put({ ...row, local_only: false })
  const queued = await tx.objectStore('mutations').getAll()
  for (const mutation of queued) {
    if (mutation.entity !== 'photo' || mutation.entity_id !== id) continue
    await tx.objectStore('mutations').put({ ...mutation, payload: { ...mutation.payload, local_only: false } })
  }
  await tx.objectStore('photoFailures').delete(id)
  await tx.done
  bump()
  return true
}

export async function listPhotoFailures(): Promise<PhotoFailure[]> {
  return (await dbPromise).getAll('photoFailures')
}

export async function setPhotoFailure(failure: PhotoFailure): Promise<void> {
  await (await dbPromise).put('photoFailures', failure)
  bump()
}

export async function clearPhotoFailure(id: string): Promise<void> {
  await (await dbPromise).delete('photoFailures', id)
  bump()
}

export async function blockedPhotoIds(): Promise<Set<string>> {
  const db = await dbPromise
  const [failures, photos] = await Promise.all([db.getAll('photoFailures'), db.getAll('photos')])
  const localIds = new Set(photos.filter((row) => row.local_only && !row.deleted_at).map((row) => row.id))
  return new Set(failures.filter((failure) => localIds.has(failure.id)).map((failure) => failure.id))
}

// Sanitizing an existing processed JPEG changes its content hash, not its ID.
// Keep the old blob until the new row and queued payload commit atomically.
export async function sanitizePhotoBlob(id: string, previousSha: string, sha256: string, bytes: number, blob: Blob): Promise<void> {
  const db = await dbPromise
  const tx = db.transaction(['photos', 'mutations', 'photoBlobs', 'photoFailures'], 'readwrite')
  const row = await tx.objectStore('photos').get(id)
  if (!row || row.local_only !== true || row.deleted_at || row.sha256 !== previousSha) throw new Error('Photo changed during retry')
  const owner = (await tx.objectStore('photos').getAll()).find((photo) => photo.sha256 === sha256 && photo.id !== id && !photo.deleted_at)
  if (owner) throw new Error('Sanitized photo already exists')
  await tx.objectStore('photoBlobs').put({ sha256, blob })
  await tx.objectStore('photos').put({ ...row, sha256, bytes })
  const queued = await tx.objectStore('mutations').getAll()
  for (const mutation of queued) {
    if (mutation.entity === 'photo' && mutation.entity_id === id) {
      await tx.objectStore('mutations').put({ ...mutation, payload: { ...mutation.payload, sha256, bytes } })
    }
  }
  await tx.done
  bump()
}

export interface PhotoReplacement {
  sha256: string
  width: number
  height: number
  bytes: number
}

function mutationPayload(row: StoredRow): Record<string, unknown> {
  const { id: _id, updated_at: _at, updated_by: _by, server_seq: _seq, deleted_at: _deleted, ...payload } = row
  void _id; void _at; void _by; void _seq; void _deleted
  return payload
}

// F17-10: a photo decision and all affected queued references commit together.
export async function resolveBlockedPhoto(id: string, replacement: PhotoReplacement | null): Promise<void> {
  const db = await dbPromise
  const tx = db.transaction(['photos', 'boxes', 'items', 'mutations', 'meta', 'photoFailures'], 'readwrite')
  const photo = await tx.objectStore('photos').get(id)
  if (!photo) throw new Error('Photo not found')
  const now = new Date().toISOString()
  const queued = (await tx.objectStore('mutations').getAll()).sort((a, b) => a.client_seq - b.client_seq)
  let seq = Number((await tx.objectStore('meta').get('nextSeq'))?.value ?? 1)
  const append = (entity: Entity, entityId: string, op: 'upsert' | 'delete', payload: Record<string, unknown>) => {
    void tx.objectStore('mutations').put({
      client_seq: seq++, client_id: clientId, entity, entity_id: entityId, op, payload, occurred_at: now,
    })
  }

  if (replacement) {
    const row = { ...photo, ...replacement, mime: 'image/jpeg', local_only: true,
      updated_at: now, updated_by: actorId, server_seq: 0, deleted_at: null }
    await tx.objectStore('photos').put(row)
    const previous = queued.filter((m) => m.entity === 'photo' && m.entity_id === id)
    if (previous[0]) {
      await tx.objectStore('mutations').put({ ...previous[0], op: 'upsert', payload: mutationPayload(row) })
      for (const stale of previous.slice(1)) await tx.objectStore('mutations').delete(stale.client_seq)
    } else append('photo', id, 'upsert', mutationPayload(row))
    // Keep only the latest full box/item state: an older write may still refer
    // to the rejected bytes even though the current row uses the replacement.
    for (const entity of ['box', 'item'] as const) {
      const store = tx.objectStore(entity === 'box' ? 'boxes' : 'items')
      for (const row of await store.getAll() as StoredRow[]) {
        const mutations = queued.filter((m) => m.entity === entity && m.entity_id === row.id)
        if (!mutations.some((m) => m.payload.photo_id === id)) continue
        for (const stale of mutations) await tx.objectStore('mutations').delete(stale.client_seq)
        append(entity, row.id, row.deleted_at ? 'delete' : 'upsert', row.deleted_at ? {} : mutationPayload(row))
      }
    }
  } else {
    const affected: { entity: 'box' | 'item'; row: StoredRow }[] = []
    for (const entity of ['box', 'item'] as const) {
      const store = tx.objectStore(entity === 'box' ? 'boxes' : 'items')
      for (const row of await store.getAll() as StoredRow[]) {
        if (row.photo_id !== id || row.deleted_at) continue
        const next = { ...row, photo_id: null, updated_at: now, updated_by: actorId, server_seq: 0 }
        await store.put(next)
        affected.push({ entity, row: next })
      }
    }
    for (const mutation of queued) {
      if (mutation.entity === 'photo' && mutation.entity_id === id) {
        await tx.objectStore('mutations').delete(mutation.client_seq)
      } else if ((mutation.entity === 'box' || mutation.entity === 'item') && mutation.payload.photo_id === id) {
        await tx.objectStore('mutations').put({ ...mutation, payload: { ...mutation.payload, photo_id: null } })
      }
    }
    for (const { entity, row } of affected) append(entity, row.id, 'upsert', mutationPayload(row))
    await tx.objectStore('photos').put({ ...photo, local_only: true, deleted_at: now, updated_at: now, updated_by: actorId, server_seq: 0 })
    append('photo', id, 'delete', {})
  }
  await tx.objectStore('photoFailures').delete(id)
  await tx.objectStore('meta').put({ key: 'nextSeq', value: seq })
  await tx.done
  bump()
}

export function debugStats(): { clientId: string; cursor: number; actorId: string } {
  return { clientId, cursor, actorId }
}

export type ReplicaDB = IDBPDatabase<Schema>
