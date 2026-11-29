// Replica + meta stores. No React here: the real app copies this module as-is.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'

export const DB_NAME = 'kellerkind-poc-01'

export interface Box {
  id: string
  name: string
  updated_at: string
  server_seq: number
}

export interface Mutation {
  client_seq: number
  client_id: string
  entity: string
  entity_id: string
  op: 'create' | 'update' | 'delete'
  payload: Record<string, unknown>
  occurred_at: string
}

export interface ServerRow {
  entity: string
  entity_id: string
  data: Record<string, unknown>
  server_seq: number
  updated_at: string
  deleted: boolean
  by: string
}

interface MetaRow {
  key: string
  value: string | number
}

interface Schema extends DBSchema {
  boxes: { key: string; value: Box }
  mutations: { key: number; value: Mutation }
  meta: { key: string; value: MetaRow }
}

export const dbPromise = openDB<Schema>(DB_NAME, 1, {
  upgrade(db) {
    db.createObjectStore('boxes', { keyPath: 'id' })
    db.createObjectStore('mutations', { keyPath: 'client_seq' })
    db.createObjectStore('meta', { keyPath: 'key' })
  },
})

// Crockford base32 ULID: 10 chars time + 16 chars randomness.
function ulid(): string {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
  let t = Date.now()
  let out = ''
  for (let i = 0; i < 10; i++) {
    out = alphabet[t % 32] + out
    t = Math.floor(t / 32)
  }
  for (const b of crypto.getRandomValues(new Uint8Array(16))) out += alphabet[b % 32]
  return out
}

let clientId = ''
let cursor = 0

export async function initReplica(): Promise<void> {
  const db = await dbPromise
  const tx = db.transaction('meta', 'readwrite')
  const store = tx.objectStore('meta')
  let idRow = await store.get('client_id')
  if (!idRow) {
    idRow = { key: 'client_id', value: ulid() }
    await store.put(idRow)
  }
  await tx.done
  clientId = String(idRow.value)
  const cursorRow = await db.get('meta', 'cursor')
  cursor = cursorRow ? Number(cursorRow.value) : 0
}

export function getClientId(): string {
  return clientId
}

export function getCursor(): number {
  return cursor
}

export async function setCursor(value: number): Promise<void> {
  cursor = value
  await (await dbPromise).put('meta', { key: 'cursor', value })
}

export async function listBoxes(): Promise<Box[]> {
  const boxes = await (await dbPromise).getAll('boxes')
  return boxes.sort((a, b) => a.name.localeCompare(b.name))
}

export async function upsertServerRow(row: ServerRow): Promise<void> {
  const db = await dbPromise
  if (row.deleted) {
    await db.delete('boxes', row.entity_id)
    return
  }
  const name = typeof row.data.name === 'string' ? row.data.name : '(unnamed)'
  await db.put('boxes', {
    id: row.entity_id,
    name,
    updated_at: row.updated_at,
    server_seq: row.server_seq,
  })
}

// The local row AND its queued mutation are written in ONE IndexedDB transaction.
export async function writeBox(input: { id?: string; name: string }): Promise<Box> {
  const db = await dbPromise
  const tx = db.transaction(['boxes', 'mutations', 'meta'], 'readwrite')
  const meta = tx.objectStore('meta')
  const seqRow = await meta.get('nextSeq')
  const clientSeq = seqRow ? Number(seqRow.value) : 1
  await meta.put({ key: 'nextSeq', value: clientSeq + 1 })

  const id = input.id ?? ulid()
  const occurredAt = new Date().toISOString()
  const box: Box = { id, name: input.name, updated_at: occurredAt, server_seq: 0 }
  await tx.objectStore('boxes').put(box)
  await tx.objectStore('mutations').put({
    client_seq: clientSeq,
    client_id: clientId,
    entity: 'box',
    entity_id: id,
    op: input.id ? 'update' : 'create',
    payload: { name: input.name },
    occurred_at: occurredAt,
  })
  await tx.done
  return box
}
