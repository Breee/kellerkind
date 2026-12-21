// Push-then-pull loop, based on PoC 01. One tab syncs at a time (Web Locks).
// Nothing here blocks inventory writes: the queue is always durable first.
import { api, ApiError } from '@/lib/api'
import { t, type MessageKey } from '@/lib/i18n'
import {
  applyPushOutcomes, commitPullPage, commitSnapshot, confirmUserSwitch, getClientId, getCursor,
  getPendingSwitch, blockedPhotoIds, dbPromise, getSyncError, reconciliationDone, reloadCursor, setSyncError,
} from './db'
import { pendingCount, pendingMutations, queuedChanges } from './queue'
import { recoverPhotosForVersion, uploadPendingPhotos } from '@/lib/photos'
import type { Entity, PushConflict, ServerPage, ServerSnapshot } from './types'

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
let retrySync = false
let backoff = 1000
let names = new Map<string, string>()

export function subscribeSync(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function getSyncStatus(): Status { return status }

async function refreshCursor(): Promise<number> {
  const stored = Number((await (await dbPromise).get('meta', 'cursor'))?.value ?? 0)
  if (stored > getCursor()) reloadCursor(stored)
  return getCursor()
}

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
): Promise<void> {
  for (const conflict of conflicts) {
    const entity = bySeq.get(conflict.client_seq) ?? 'box'
    if (conflict.reason !== 'lww') continue
    const name = conflict.winner_by ? await winnerName(conflict.winner_by) : t('sync.member')
    setStatus({
      conflict: {
        id: `${conflict.client_seq}`,
        text: t('sync.conflict', { name, entity: t(entityKeys[entity]) }),
      },
    })
  }
}

class SyncFailure extends Error {
  constructor(readonly state: SyncState, message: string) {
    super(message)
    this.name = 'SyncFailure'
  }
}

async function pushAll(): Promise<void> {
  // Bytes first, then independent rows. Only references to blocked photos wait.
  const blockedPhotos = new Set<string>()
  try {
    await recoverPhotosForVersion()
    for (const id of await blockedPhotoIds()) blockedPhotos.add(id)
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
    if (batch.length === 0) return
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
    await applyPushOutcomes(batch, response)
    // Push outcomes acknowledge writes, never downloaded remote rows. Retained
    // rejections keep their own visible diagnostic until resolved.
    await reportConflicts(response.conflicts, new Map(batch.map((m) => [m.client_seq, m.entity])))
  }
}

async function pullAll(): Promise<void> {
  while (true) {
    let page: ServerPage
    try {
      page = await api.get<ServerPage>(`/sync/pull?cursor=${await refreshCursor()}`)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw new SyncFailure('auth', error.message)
      if (error instanceof ApiError && error.status === 409 && error.code === 'app_version') {
        throw new SyncFailure('app_version', error.message)
      }
      throw error
    }
    await commitPullPage(page)
    if (!page.more) return
  }
}

async function reconcileOnce(): Promise<void> {
  if (await reconciliationDone()) return
  let snapshot: ServerSnapshot
  try {
    snapshot = await api.get<ServerSnapshot>('/sync/snapshot')
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) throw new SyncFailure('auth', error.message)
    if (error instanceof ApiError && error.status === 409 && error.code === 'app_version') {
      throw new SyncFailure('app_version', error.message)
    }
    throw error
  }
  await commitSnapshot(snapshot)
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
      if (!lock) { retrySync = true; return 'skipped' }
      try {
        await reconcileOnce()
        await pushAll()
        const rejected = (await queuedChanges()).filter((mutation) => mutation.rejected_reason)
        const rejectedDetail = rejected.map((mutation) => t('sync.rejected', {
          entity: t(entityKeys[mutation.entity]), message: mutation.rejected_message || mutation.rejected_reason || '',
        })).join('\n')
        await setSyncError(rejectedDetail || null)
        await pullAll()
        backoff = 1000
        setStatus({ state: rejected.length ? 'degraded' : 'ok', errorDetails: rejectedDetail || null, lastSync: new Date().toISOString() })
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
    // A local-write may lose the one-tab lock. Pull after the winner finishes,
    // rather than leaving this tab stale until the next minute/focus event.
    if (event.data?.type === 'local-write' || (event.data?.type === 'sync-done' && retrySync)) {
      retrySync = false
      scheduleSync()
    }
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
