// Push-then-pull sync loop. No React here.
import {
  getClientId, getCursor, setCursor, upsertServerRow, type ServerRow,
} from './db'
import { acknowledge, pendingCount, pendingMutations } from './queue'

const LOCK = 'kellerkind-poc-sync'
const CHANNEL = 'kellerkind-poc-sync-events'
const channel = new BroadcastChannel(CHANNEL)

interface View { online: boolean; pending: number }
interface Msg { type: 'local-write' | 'sync-done' }

let view: View = { online: navigator.onLine, pending: 0 }
const listeners = new Set<() => void>()
let lockSkips = 0
let lockHeld = false
let releaseGate: (() => void) | null = null
let debounceTimer: number | undefined
let backoff = 1000

export function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function getSnapshot(): View { return view }

async function refresh(): Promise<void> {
  const next = { online: navigator.onLine, pending: await pendingCount() }
  if (next.online !== view.online || next.pending !== view.pending) {
    view = next
    listeners.forEach((fn) => fn())
  }
}

async function pushAll(): Promise<void> {
  const clientId = getClientId()
  while (true) {
    const batch = await pendingMutations(200)
    if (batch.length === 0) return
    const res = await fetch('/api/sync/push', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_id: clientId, mutations: batch }),
    })
    if (!res.ok) throw new Error(`push ${res.status}`)
    const body = (await res.json()) as { applied: number[]; cursor: number; conflicts: unknown[] }
    const acked = new Set(body.applied)
    await acknowledge(batch.filter((m) => acked.has(m.client_seq)).map((m) => m.client_seq))
    if (body.applied.length < batch.length) return // server refused some: do not spin
  }
}

async function pullAll(): Promise<void> {
  let cursor = getCursor()
  while (true) {
    const res = await fetch(`/api/sync/pull?cursor=${cursor}`)
    if (!res.ok) throw new Error(`pull ${res.status}`)
    const body = (await res.json()) as { rows: ServerRow[]; cursor: number }
    for (const row of body.rows) await upsertServerRow(row)
    await setCursor(body.cursor)
    if (body.rows.length < 500 || body.cursor === cursor) return
    cursor = body.cursor
  }
}

function scheduleRetry(): void {
  const wait = backoff
  backoff = Math.min(backoff * 5, 120_000)
  window.setTimeout(() => { void syncNow() }, wait)
}

export async function syncNow(): Promise<'synced' | 'skipped' | 'offline' | 'error'> {
  if (!navigator.onLine) { await refresh(); return 'offline' }
  // Web Locks: exclusive per origin across tabs; a second tab skips instead of
  // pushing the same queue twice. Server idempotency is the safety net.
  return navigator.locks.request(LOCK, { ifAvailable: true }, async (lock) => {
    if (!lock) { lockSkips++; return 'skipped' }
    try {
      await pushAll()
      await pullAll()
      backoff = 1000
      channel.postMessage({ type: 'sync-done' } satisfies Msg)
      return 'synced'
    } catch (err) {
      console.error('sync failed', err)
      scheduleRetry()
      return 'error'
    } finally {
      await refresh()
    }
  })
}

export function scheduleSync(delay = 500): void {
  if (debounceTimer !== undefined) window.clearTimeout(debounceTimer)
  debounceTimer = window.setTimeout(() => { debounceTimer = undefined; void syncNow() }, delay)
}

// Called by the UI right after one local write commits.
export async function notifyLocalWrite(): Promise<void> {
  await refresh()
  channel.postMessage({ type: 'local-write' } satisfies Msg)
  scheduleSync()
}

export function startSyncLoop(): () => void {
  const onOnline = () => { void refresh(); void syncNow() }
  const onOffline = () => { void refresh() }
  const onFocus = () => { void refresh(); void syncNow() }
  const onVisibility = () => { if (!document.hidden) { void refresh(); void syncNow() } }
  const onMessage = (event: MessageEvent<Msg>) => {
    void refresh()
    if (event.data?.type === 'local-write') scheduleSync()
  }
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  window.addEventListener('focus', onFocus)
  document.addEventListener('visibilitychange', onVisibility)
  channel.addEventListener('message', onMessage)
  const interval = window.setInterval(() => {
    if (!document.hidden && navigator.onLine) void syncNow()
  }, 60_000)
  void refresh()
  void syncNow()
  return () => {
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOffline)
    window.removeEventListener('focus', onFocus)
    document.removeEventListener('visibilitychange', onVisibility)
    channel.removeEventListener('message', onMessage)
    window.clearInterval(interval)
    channel.close()
  }
}

// Test-only hooks: prove the Web Locks guard deterministically.
export function exposeDebug(): void {
  Object.assign(window, {
    __poc: {
      syncNow,
      stats: () => ({
        lockSkips, lockHeld, pending: view.pending, online: view.online, clientId: getClientId(),
      }),
      holdLock: () => navigator.locks.request(LOCK, async () => {
        lockHeld = true
        await new Promise<void>((resolve) => { releaseGate = resolve })
        lockHeld = false
      }),
      releaseLock: () => { releaseGate?.(); releaseGate = null },
    },
  })
}
