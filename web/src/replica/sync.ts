// Push-then-pull loop, based on PoC 01. One tab syncs at a time (Web Locks).
// Nothing here blocks inventory writes: the queue is always durable first.
import { api, ApiError } from '@/lib/api'
import { t, type MessageKey } from '@/lib/i18n'
import {
  applyServerRow, confirmUserSwitch, getClientId, getCursor, getPendingSwitch,
  blockedPhotoIds, getSyncError, setCursor, setSyncError,
} from './db'
import { acknowledge, pendingCount, pendingMutations } from './queue'
import { uploadPendingPhotos } from '@/lib/photos'
import type { Entity, PushConflict, ServerPage } from './types'

const LOCK = 'kellerkind-sync'
const CHANNEL = 'kellerkind-sync-events'
const MAX_BATCH = 200

export type SyncState = 'ok' | 'offline' | 'auth' | 'app_version' | 'degraded' | 'quota'

export interface ConflictNotice {
  id: string
  text: string
}

export interface Status {
  online: boolean
  pending: number
  state: SyncState
  lastSync: string | null
  conflict: ConflictNotice | null
  switchUser: string | null
  errorDetails: string | null
}

let status: Status = {
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  pending: 0,
  state: 'ok',
  lastSync: null,
  conflict: null,
  switchUser: null,
  errorDetails: null,
}
const listeners = new Set<() => void>()
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL) : null
let debounceTimer: ReturnType<typeof setTimeout> | undefined
let backoff = 1000
let names = new Map<string, string>()

export function subscribeSync(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function getSyncStatus(): Status { return status }

export function reportWriteError(error: unknown): void {
  if (error instanceof Error && error.name === 'QuotaExceededError') setStatus({ state: 'quota' })
}

function setStatus(patch: Partial<Status>): void {
  const next = { ...status, ...patch }
  if (Object.keys(patch).every((key) => {
    const k = key as keyof Status
    return next[k] === status[k]
  })) return
  status = next
  listeners.forEach((fn) => fn())
}

export function setSyncState(state: SyncState): void {
  setStatus({ state })
}

export async function dismissSyncError(): Promise<void> {
  await setSyncError(null)
  setStatus({ errorDetails: null, state: 'ok' })
}

export function dismissConflict(): void {
  setStatus({ conflict: null })
}

export function dismissSwitch(): void {
  setStatus({ switchUser: null })
}

export function checkUserSwitch(meId?: string): void {
  const from = getPendingSwitch()
  if (from && meId) setStatus({ switchUser: from })
}

export async function acceptUserSwitch(meId: string): Promise<void> {
  await confirmUserSwitch(meId)
  setStatus({ switchUser: null, pending: 0 })
  await syncNow()
}

async function refresh(): Promise<void> {
  setStatus({ online: typeof navigator !== 'undefined' ? navigator.onLine : true, pending: await pendingCount() })
}

async function winnerName(id: string): Promise<string> {
  if (names.has(id)) return names.get(id)!
  try {
    const me = JSON.parse(localStorage.getItem('kellerkind:me') ?? '{}') as { id?: string; display_name?: string; displayName?: string }
    if (me.id === id) return me.display_name ?? me.displayName ?? t('sync.you')
    const users = await api.get<{ users: { id: string; display_name: string }[] }>('/users')
    names = new Map(users.users.map((user) => [user.id, user.display_name]))
    return names.get(id) ?? t('sync.member')
  } catch {
    return t('sync.member')
  }
}

const entityKeys: Record<Entity, MessageKey> = {
  section: 'sync.entity.section', location: 'sync.entity.location', code: 'sync.entity.code',
  box: 'sync.entity.box', item: 'sync.entity.item', photo: 'sync.entity.photo',
}

async function reportConflicts(
  conflicts: PushConflict[], bySeq: Map<number, Entity>,
): Promise<string> {
  const rejected: string[] = []
  for (const conflict of conflicts) {
    const entity = bySeq.get(conflict.client_seq) ?? 'box'
    if (conflict.reason !== 'lww') {
      rejected.push(t('sync.rejected', { entity: t(entityKeys[entity]), message: conflict.message || conflict.reason }))
      continue
    }
    const name = conflict.winner_by ? await winnerName(conflict.winner_by) : t('sync.member')
    setStatus({
      conflict: {
        id: `${conflict.client_seq}`,
        text: t('sync.conflict', { name, entity: t(entityKeys[entity]) }),
      },
    })
  }
  return rejected.join('\n')
}

class SyncFailure extends Error {
  constructor(readonly state: SyncState, message: string) {
    super(message)
    this.name = 'SyncFailure'
  }
}

async function pushAll(): Promise<string> {
  const rejectedAll: string[] = []
  // Bytes first, then independent rows. Only references to blocked photos wait.
  const blockedPhotos = await blockedPhotoIds()
  try {
    for (const id of await uploadPendingPhotos()) blockedPhotos.add(id)
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) throw new SyncFailure('auth', error.message)
    if (error instanceof ApiError && error.status === 409 && error.code === 'app_version') {
      throw new SyncFailure('app_version', error.message)
    }
    throw new SyncFailure('degraded', error instanceof Error ? error.message : 'photo upload failed')
  }
  while (true) {
    const batch = await pendingMutations(MAX_BATCH, blockedPhotos)
    if (batch.length === 0) return rejectedAll.join('\n')
    let response: { applied: number[]; cursor: number; conflicts: PushConflict[] }
    try {
      response = await api.post('/sync/push', { client_id: getClientId(), mutations: batch })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw new SyncFailure('auth', error.message)
      if (error instanceof ApiError && error.status === 409 && error.code === 'app_version') {
        throw new SyncFailure('app_version', error.message)
      }
      throw new SyncFailure('degraded', error instanceof Error ? error.message : 'push failed')
    }
    const acked = new Set([...response.applied, ...response.conflicts.map((c) => c.client_seq)])
    await acknowledge(batch.filter((m) => acked.has(m.client_seq)).map((m) => m.client_seq))
    const rejected = await reportConflicts(response.conflicts, new Map(batch.map((m) => [m.client_seq, m.entity])))
    if (response.cursor > 0) await setCursor(response.cursor)
    if (rejected) rejectedAll.push(rejected)
    if (acked.size < batch.length) return rejectedAll.join('\n') // server refused some; do not spin
  }
}

async function pullPage(snapshot: boolean): Promise<boolean> {
  const path = snapshot ? '/sync/snapshot' : '/sync/pull'
  let page: ServerPage
  try {
    page = await api.get<ServerPage>(`${path}?cursor=${getCursor()}`)
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) throw new SyncFailure('auth', error.message)
    if (error instanceof ApiError && error.status === 409 && error.code === 'app_version') {
      throw new SyncFailure('app_version', error.message)
    }
    throw error
  }
  for (const row of page.rows) await applyServerRow(row) // server_seq order
  if (page.cursor > getCursor()) await setCursor(page.cursor)
  return page.more
}

async function pullAll(): Promise<void> {
  const fresh = getCursor() === 0
  let more = await pullPage(fresh)
  while (more) more = await pullPage(false)
}

function scheduleRetry(): void {
  const wait = backoff
  backoff = Math.min(backoff * 5, 120_000)
  setTimeout(() => { void syncNow() }, wait)
}

export async function syncNow(): Promise<'synced' | 'skipped' | 'offline' | 'error'> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    setStatus({ state: 'offline' })
    await refresh()
    return 'offline'
  }
  if (status.state === 'app_version') return 'error'
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request(LOCK, { ifAvailable: true }, async (lock) => {
      if (!lock) return 'skipped'
      try {
        const rejected = await pushAll()
        if (rejected) await setSyncError(rejected)
        const persistedError = await getSyncError()
        await pullAll()
        backoff = 1000
        setStatus({ state: persistedError ? 'degraded' : 'ok', errorDetails: persistedError, lastSync: new Date().toISOString() })
        channel?.postMessage({ type: 'sync-done' })
        return 'synced'
      } catch (error) {
        // A request that fails because the browser went offline is not a sync fault:
        // the queue stays as it is and the offline badge explains it.
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setStatus({ state: 'offline' })
          return 'offline'
        }
        const state = error instanceof SyncFailure ? error.state : 'degraded'
        const detail = error instanceof ApiError
          ? `${error.message} (HTTP ${error.status}${error.code ? `, ${error.code}` : ''})`
          : error instanceof Error ? error.message : String(error)
        const previousError = await getSyncError()
        const previousLines = previousError?.split('\n') ?? []
        const errorDetails = previousLines.includes(detail)
          ? previousError!
          : [...previousLines, detail].slice(-20).join('\n')
        await setSyncError(errorDetails)
        setStatus({ state, errorDetails })
        if (state !== 'auth' && state !== 'app_version' && state !== 'quota') scheduleRetry()
        return 'error'
      } finally {
        await refresh()
      }
    })
  }
  return 'skipped'
}

export function scheduleSync(delay = 500): void {
  if (debounceTimer !== undefined) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = undefined
    void syncNow()
  }, delay)
}

// Called after a local write commits: pending updates immediately, push soon.
export async function notifyLocalWrite(): Promise<void> {
  await refresh()
  channel?.postMessage({ type: 'local-write' })
  scheduleSync()
}

export function startSyncLoop(): () => void {
  const onOnline = () => { void refresh(); void syncNow() }
  const onOffline = () => { void refresh(); setStatus({ state: 'offline' }) }
  const onFocus = () => { void refresh(); void syncNow() }
  const onVisibility = () => { if (!document.hidden) { void refresh(); void syncNow() } }
  const onMessage = (event: MessageEvent<{ type: string }>) => {
    void refresh()
    if (event.data?.type === 'local-write') scheduleSync()
  }
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  window.addEventListener('focus', onFocus)
  document.addEventListener('visibilitychange', onVisibility)
  channel?.addEventListener('message', onMessage)
  const interval = setInterval(() => {
    if (!document.hidden && navigator.onLine) void syncNow()
  }, 60_000)
  void getSyncError().then((errorDetails) => {
    if (errorDetails) setStatus({ state: 'degraded', errorDetails })
  })
  void refresh()
  void syncNow()
  return () => {
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOffline)
    window.removeEventListener('focus', onFocus)
    document.removeEventListener('visibilitychange', onVisibility)
    channel?.removeEventListener('message', onMessage)
    clearInterval(interval)
    channel?.close()
  }
}
