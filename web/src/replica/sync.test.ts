import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyPushOutcomes, commitPullPage, commitSnapshot, dbPromise, deleteEntity, discardRejected,
  getCursor, getSyncError, initReplica, listRows, reconciliationDone, reloadCursor, restoreBox, retryRejected, setCursor, setSyncError, writeEntity, writeItemRevision,
} from './db'
import type { ItemRow } from './types'
import { pendingCount, pendingMutations, queuedChanges } from './queue'
import type { BoxRow, ServerPage } from './types'
import { getSyncStatus, syncNow } from './sync'

const common = { updated_at: '2026-12-19T12:00:00Z', updated_by: 'remote', deleted_at: null, local_only: false }

describe('sync read cursor', () => {
  beforeEach(async () => {
    vi.unstubAllGlobals()
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
      onLine: true,
      locks: { request: (_name: string, _options: unknown, run: (lock: object) => unknown) => Promise.resolve(run({})) },
    } })
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value) },
    })
    const db = await dbPromise
    await Promise.all((['sections', 'locations', 'codes', 'boxes', 'items', 'photos', 'mutations', 'meta', 'scans', 'photoBlobs', 'photoFailures', 'serverRows'] as const).map((store) => db.clear(store)))
    await initReplica()
    await setCursor(10)
  })

  it('pulls concurrent remote rows below the cursor returned by a push', async () => {
    const boxId = await writeEntity('box', { name: 'Local edit' })
    const box = (await listRows<BoxRow>('box')).find((row) => row.id === boxId)!
    const remote: ServerPage['rows'][number] = {
      ...common, id: '01MAAAAAAAAAAAAAAAAAAAAAAAA1', entity: 'item', box_id: boxId,
      name: 'Written by the other admin', quantity: 1, unit: 'pcs', barcode: null,
      product_name: null, notes: '', photo_id: null, sort: 0, expiry: null,
      size: '', person: '', season: '', frozen_on: null, kind: '', opened: false,
      tag: '', item_type: 'things', compartment: '', icon: '', server_seq: 11,
    }
    const local: ServerPage['rows'][number] = { ...box, entity: 'box', server_seq: 12 }
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/sync/push')) return Response.json({ applied: [1], conflicts: [], cursor: 12 })
      if (url.endsWith('/sync/snapshot')) return Response.json({ rows: [], read_through: 0 })
      if (url.includes('cursor=10')) return Response.json({ rows: [remote, local], cursor: 12, more: false })
      throw new Error(`Unexpected request ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    expect(await syncNow(), (await getSyncError()) ?? undefined).toBe('synced')
    expect((await listRows<ItemRow>('item')).find((row) => row.id === remote.id)?.name).toBe('Written by the other admin')
    expect(getCursor()).toBe(12)
    expect(await pendingCount()).toBe(0)
    expect(String(fetchMock.mock.calls[2][0])).toContain('cursor=10')
  })

  it('repairs skipped rows once without overwriting pending local edits', async () => {
    const boxId = '01MAAAAAAAAAAAAAAAAAAAAAAAA2'
    await writeEntity('box', { name: 'Keep local edit' }, boxId)
    await setCursor(12)
    const remote: ServerPage['rows'][number] = {
      ...common, entity: 'item', id: '01MAAAAAAAAAAAAAAAAAAAAAAAA3', box_id: boxId,
      name: 'Recovered missing item', quantity: 1, unit: 'pcs', server_seq: 11,
    }
    const stale: ServerPage['rows'][number] = {
      ...common, entity: 'box', id: boxId, name: 'Older server box', server_seq: 10,
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/sync/push')) return Response.json({ applied: [1], conflicts: [], cursor: 13 })
      if (url.endsWith('/sync/snapshot')) return Response.json({ rows: [remote, stale], read_through: 12 })
      if (url.includes('cursor=12')) return Response.json({ rows: [], cursor: 12, more: false })
      throw new Error(`Unexpected request ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    expect(await syncNow()).toBe('synced')
    expect((await listRows<ItemRow>('item')).find((row) => row.id === remote.id)?.name).toBe('Recovered missing item')
    expect((await listRows<BoxRow>('box')).find((row) => row.id === boxId)?.name).toBe('Keep local edit')
    expect(await pendingCount()).toBe(0)
    expect(getCursor()).toBe(12)
    const calls = fetchMock.mock.calls.length
    expect(await syncNow()).toBe('synced')
    expect(fetchMock).toHaveBeenCalledTimes(calls + 1)
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('/sync/pull?cursor=12')
  })

  it('keeps remote base and local working value across a pending pull', async () => {
    const boxId = await writeEntity('box', { name: 'Local name' })
    const remote: ServerPage['rows'][number] = {
      ...common, entity: 'box', id: boxId, name: 'Remote name', server_seq: 11,
    }
    await commitPullPage({ rows: [remote], cursor: 11, more: false })
    expect((await listRows<BoxRow>('box'))[0].name).toBe('Local name')
    expect(await pendingCount()).toBe(1)
    expect((await (await dbPromise).get('serverRows', `box:${boxId}`))?.row.name).toBe('Remote name')
  })

  it('retains a validation rejection, retries explicitly, and discards to base', async () => {
    const id = await writeEntity('box', { name: 'Attempted name' })
    const batch = await pendingMutations(200)
    const conflict = { client_seq: batch[0].client_seq, entity_id: id, reason: 'conflict', winner_updated_at: '', winner_by: '', message: 'Name already exists' }
    await applyPushOutcomes(batch, { applied: [], conflicts: [conflict] })
    expect((await pendingMutations(200))).toHaveLength(0)
    expect((await pendingCount())).toBe(1)
    expect((await listRows<BoxRow>('box'))[0].name).toBe('Attempted name')
    await retryRejected(batch[0].client_seq)
    expect((await pendingMutations(200))).toHaveLength(1)
    const current = (await pendingMutations(200))[0]
    await applyPushOutcomes([current], { applied: [], conflicts: [conflict] })
    await discardRejected(batch[0].client_seq)
    expect(await pendingCount()).toBe(0)
    expect(await listRows<BoxRow>('box')).toHaveLength(0)
  })

  it('restores an already downloaded LWW winner when the local edit loses', async () => {
    const id = await writeEntity('box', { name: 'Local older edit' })
    const winner: ServerPage['rows'][number] = { ...common, entity: 'box', id, name: 'Remote newer winner', server_seq: 11 }
    await commitPullPage({ rows: [winner], cursor: 11, more: false })
    const batch = await pendingMutations(200)
    await applyPushOutcomes(batch, { applied: [], conflicts: [{ client_seq: batch[0].client_seq, entity_id: id, reason: 'lww', winner_updated_at: common.updated_at, winner_by: 'remote', message: 'Newer edit wins' }] })
    expect((await listRows<BoxRow>('box'))[0].name).toBe('Remote newer winner')
    expect(await pendingCount()).toBe(0)
    await commitPullPage({ rows: [], cursor: 11, more: false })
    expect((await listRows<BoxRow>('box'))[0].name).toBe('Remote newer winner')
  })

  it('keeps an LWW loss visible until its winner is pulled', async () => {
    const id = await writeEntity('box', { name: 'Local edit' })
    const batch = await pendingMutations(200)
    await applyPushOutcomes(batch, { applied: [], conflicts: [{ client_seq: batch[0].client_seq, entity_id: id, reason: 'lww', winner_updated_at: common.updated_at, winner_by: 'remote', message: 'Newer edit wins' }] })
    expect((await listRows<BoxRow>('box'))[0].name).toBe('Local edit')
    const winner: ServerPage['rows'][number] = { ...common, entity: 'box', id, name: 'Pulled winner', server_seq: 11 }
    await commitPullPage({ rows: [winner], cursor: 11, more: false })
    expect((await listRows<BoxRow>('box'))[0].name).toBe('Pulled winner')
  })

  it('does not acknowledge an incomplete or duplicate push response', async () => {
    await writeEntity('box', { name: 'Keep queued' })
    const batch = await pendingMutations(200)
    await expect(applyPushOutcomes(batch, { applied: [], conflicts: [] })).rejects.toThrow('Incomplete')
    await expect(applyPushOutcomes(batch, { applied: [batch[0].client_seq, batch[0].client_seq], conflicts: [] })).rejects.toThrow('Incomplete')
    expect(await pendingCount()).toBe(1)
  })

  it('commits each pull page with its cursor and rejects bad ordering', async () => {
    const first: ServerPage['rows'][number] = { ...common, entity: 'box', id: '01MAAAAAAAAAAAAAAAAAAAAAAAA4', name: 'First', server_seq: 11 }
    const second: ServerPage['rows'][number] = { ...common, entity: 'box', id: '01MAAAAAAAAAAAAAAAAAAAAAAAA5', name: 'Second', server_seq: 12 }
    await commitPullPage({ rows: [first], cursor: 11, more: true })
    expect(getCursor()).toBe(11)
    await expect(commitPullPage({ rows: [second, first], cursor: 12, more: false })).rejects.toThrow('Invalid pull ordering')
    expect(getCursor()).toBe(11)
    await commitPullPage({ rows: [second], cursor: 12, more: false })
    expect(getCursor()).toBe(12)
  })

  it('rejects an empty page that claims unread server rows', async () => {
    await expect(commitPullPage({ rows: [], cursor: 12, more: false })).rejects.toThrow('Invalid pull cursor')
    expect(getCursor()).toBe(10)
  })

  it('rejects an empty continuation page that makes no read progress', async () => {
    await expect(commitPullPage({ rows: [], cursor: 10, more: true })).rejects.toThrow('Invalid pull progress')
    expect(getCursor()).toBe(10)
  })

  it('applies an older pull response while keeping the newer durable cursor', async () => {
    // Tab A pulled a row and advanced the shared cursor before tab B applied
    // its own request. B must still project that row, not silently drop it.
    await setCursor(12)
    reloadCursor(0)
    const row: ServerPage['rows'][number] = { ...common, entity: 'box', id: '01MAAAAAAAAAAAAAAAAAAAAAAAA9', name: 'Old page', server_seq: 11 }
    await commitPullPage({ rows: [row], cursor: 11, more: false })
    expect(getCursor()).toBe(12)
    expect((await listRows<BoxRow>('box')).map((row) => row.name)).toEqual(['Old page'])
    // A delayed older response must not roll back a newer base or the cursor.
    await commitPullPage({ rows: [{ ...row, name: 'Older still', server_seq: 10 }], cursor: 10, more: false })
    expect(getCursor()).toBe(12)
    expect((await listRows<BoxRow>('box'))[0].name).toBe('Old page')
  })

  it('rejects incomplete snapshots without changing live repair state', async () => {
    await setCursor(12)
    const row: ServerPage['rows'][number] = { ...common, entity: 'box', id: '01MAAAAAAAAAAAAAAAAAAAAAAAA6', name: 'Outside boundary', server_seq: 13 }
    await expect(commitSnapshot({ rows: [row], read_through: 12 })).rejects.toThrow('Invalid snapshot')
    expect(getCursor()).toBe(12)
    expect(await reconciliationDone()).toBe(false)
  })

  it('removes pre-upgrade visible rows absent from a complete snapshot', async () => {
    const stale = { ...common, id: '01MAAAAAAAAAAAAAAAAAAAAAAAB1', name: 'Already deleted remotely', server_seq: 8 }
    await (await dbPromise).put('boxes', stale)
    const local = await writeEntity('box', { name: 'Unsynced local create' })
    await commitSnapshot({ rows: [], read_through: 10 })
    expect((await listRows<BoxRow>('box')).map((row) => row.id)).toEqual([local])
  })

  it('allows duplicate box names because identity is the ID', async () => {
    const first = await writeEntity('box', { name: 'Weihnachten' })
    const second = await writeEntity('box', { name: 'Weihnachten' })
    expect(first).not.toBe(second)
    expect((await listRows<BoxRow>('box')).map((row) => row.name)).toEqual(['Weihnachten', 'Weihnachten'])
  })

  it('preserves box/item set membership in the visible working copy', async () => {
    const box = await writeEntity('box', { name: 'Christmas' })
    const item: ServerPage['rows'][number] = {
      ...common, entity: 'item', id: '01MAAAAAAAAAAAAAAAAAAAAAAAA7', box_id: box,
      name: 'Candles', quantity: 4, server_seq: 11,
    }
    await commitSnapshot({ rows: [item], read_through: 11 })
    expect((await listRows<ItemRow>('item'))[0]).toMatchObject({ box_id: box, name: 'Candles', quantity: 4 })
  })

  it('box deletion resolves local item edits and retains item tombstones through repair', async () => {
    const box = await writeEntity('box', { name: 'Christmas' })
    const itemId = '01MAAAAAAAAAAAAAAAAAAAAAAAA8'
    const item: ServerPage['rows'][number] = {
      ...common, entity: 'item', id: itemId, box_id: box, name: 'Candles', quantity: 2, server_seq: 11,
    }
    await commitSnapshot({ rows: [item], read_through: 11 })
    await writeEntity('item', { quantity: 4 }, itemId)
    expect(await pendingCount()).toBe(2)
    await deleteEntity('box', box)
    expect(await pendingCount()).toBe(2)
    expect((await pendingMutations(200)).every((mutation) => mutation.entity === 'box')).toBe(true)
    expect((await listRows<ItemRow>('item', false))[0].deleted_at).not.toBeNull()
    await commitSnapshot({ rows: [{ ...item, name: 'Remote edit', server_seq: 12 }], read_through: 12 })
    expect((await listRows<ItemRow>('item', false))[0].deleted_at).not.toBeNull()
    await restoreBox(box)
    await commitSnapshot({ rows: [{ ...item, name: 'Remote edit', server_seq: 12 }], read_through: 12 })
    expect((await listRows<ItemRow>('item'))[0]).toMatchObject({ name: 'Remote edit', quantity: 2, deleted_at: null })
  })

  it('keeps a rejected item edit tombstoned under a remotely deleted box', async () => {
    const boxId = '01MAAAAAAAAAAAAAAAAAAAAAAAB2'
    const itemId = '01MAAAAAAAAAAAAAAAAAAAAAAAB3'
    const deletedAt = '2026-12-18T12:00:00Z'
    const box: ServerPage['rows'][number] = { ...common, entity: 'box', id: boxId, name: 'Christmas', server_seq: 11, deleted_at: deletedAt }
    const item: ServerPage['rows'][number] = { ...common, entity: 'item', id: itemId, box_id: boxId, name: 'Candles', server_seq: 12 }
    await commitSnapshot({ rows: [{ ...box, deleted_at: null }, item], read_through: 12 })
    await writeEntity('item', { quantity: 4 }, itemId)
    const batch = await pendingMutations(200)
    await applyPushOutcomes(batch, { applied: [], conflicts: [{ client_seq: batch[0].client_seq, entity_id: itemId, reason: 'conflict', winner_updated_at: '', winner_by: '', message: 'Box deleted' }] })
    await commitPullPage({ rows: [{ ...item, server_seq: 13, deleted_at: deletedAt }], cursor: 13, more: true })
    await commitPullPage({ rows: [{ ...box, server_seq: 14 }], cursor: 14, more: false })
    expect((await listRows<ItemRow>('item', false))[0].deleted_at).toBe(deletedAt)
    expect(await listRows<ItemRow>('item')).toHaveLength(0)
    await commitSnapshot({ rows: [{ ...item, server_seq: 14, deleted_at: deletedAt }, { ...box, server_seq: 13 }], read_through: 14 })
    expect((await listRows<ItemRow>('item', false))[0].deleted_at).toBe(deletedAt)
    expect(await listRows<ItemRow>('item')).toHaveLength(0)
  })

  it('does not revive an independently deleted item when restoring its box', async () => {
    const boxId = '01MAAAAAAAAAAAAAAAAAAAAAAAB2'
    const itemId = '01MAAAAAAAAAAAAAAAAAAAAAAAB3'
    const deletedAt = '2026-12-18T12:00:00Z'
    const box: ServerPage['rows'][number] = { ...common, entity: 'box', id: boxId, name: 'Christmas', server_seq: 11 }
    const item: ServerPage['rows'][number] = { ...common, entity: 'item', id: itemId, box_id: boxId, name: 'Candles', server_seq: 12, deleted_at: deletedAt }
    await commitSnapshot({ rows: [box, item], read_through: 12 })
    await deleteEntity('box', boxId)
    expect((await listRows<ItemRow>('item', false))[0].deleted_at).toBe(deletedAt)
    await restoreBox(boxId)
    await commitSnapshot({ rows: [box, item], read_through: 12 })
    expect((await listRows<ItemRow>('item', false))[0].deleted_at).toBe(deletedAt)
  })

  it('keeps an independent item deletion after a box delete and restore', async () => {
    const boxId = '01MAAAAAAAAAAAAAAAAAAAAAAAB4'
    const itemId = '01MAAAAAAAAAAAAAAAAAAAAAAAB5'
    const box: ServerPage['rows'][number] = { ...common, entity: 'box', id: boxId, name: 'Christmas', server_seq: 11 }
    const item: ServerPage['rows'][number] = { ...common, entity: 'item', id: itemId, box_id: boxId, name: 'Candles', server_seq: 12 }
    await commitSnapshot({ rows: [box, item], read_through: 12 })
    await deleteEntity('item', itemId)
    await deleteEntity('box', boxId)
    await restoreBox(boxId)
    expect((await listRows<ItemRow>('item', false))[0].deleted_at).not.toBeNull()
    const eligible = await pendingMutations(200)
    expect(eligible.some((mutation) => mutation.entity === 'item' && mutation.op === 'delete')).toBe(true)
    await commitSnapshot({ rows: [box, { ...item, server_seq: 13 }], read_through: 13 })
    expect((await listRows<ItemRow>('item', false))[0].deleted_at).not.toBeNull()
  })

  it('clears a resolved rejection error after a successful sync', async () => {
    const id = await writeEntity('section', { name: 'Taken' })
    const batch = await pendingMutations(200)
    await applyPushOutcomes(batch, { applied: [], conflicts: [{ client_seq: batch[0].client_seq, entity_id: id, reason: 'conflict', winner_updated_at: '', winner_by: '', message: 'Name taken' }] })
    await setCursor(0)
    await setSyncError('Name taken')
    await discardRejected(batch[0].client_seq)
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/sync/snapshot')) return Response.json({ rows: [], read_through: 0 })
      if (url.includes('/sync/pull')) return Response.json({ rows: [], cursor: 0, more: false })
      throw new Error(`Unexpected request ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    expect(await syncNow()).toBe('synced')
    expect(await getSyncError()).toBeNull()
    expect(getSyncStatus().state).toBe('ok')
  })

  it('a later explicit edit supersedes rejected intent', async () => {
    const id = await writeEntity('section', { name: 'Taken' })
    const batch = await pendingMutations(200)
    await applyPushOutcomes(batch, { applied: [], conflicts: [{ client_seq: batch[0].client_seq, entity_id: id, reason: 'conflict', winner_updated_at: '', winner_by: '', message: 'Name taken' }] })
    await writeEntity('section', { name: 'New name' }, id)
    const eligible = await pendingMutations(200)
    expect(eligible).toHaveLength(1)
    expect(eligible[0].payload.name).toBe('New name')
  })

  it('an atomic shopping edit supersedes rejected intent', async () => {
    const id = await writeEntity('item', { name: 'Taken', quantity: 2 })
    const batch = await pendingMutations(200)
    await applyPushOutcomes(batch, { applied: [], conflicts: [{ client_seq: batch[0].client_seq, entity_id: id, reason: 'conflict', winner_updated_at: '', winner_by: '', message: 'Rejected once' }] })
    const current = (await listRows<ItemRow>('item'))[0]
    expect(await writeItemRevision(id, current.updated_at, { quantity: 1 })).not.toBeNull()
    const eligible = await pendingMutations(200)
    expect(eligible).toHaveLength(1)
    expect(eligible[0].payload.quantity).toBe(1)
    expect((await queuedChanges()).some((mutation) => mutation.rejected_reason)).toBe(false)
  })

  it('pushes independent mutation 201 after an earlier rejection', async () => {
    const ids = await Promise.all(Array.from({ length: 201 }, (_, i) => writeEntity('box', { name: `Box ${i}` })))
    const pushes: Array<Array<{ client_seq: number; entity_id: string }>> = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/sync/snapshot')) return Response.json({ rows: [], read_through: 0 })
      if (url.endsWith('/sync/push')) {
        const body = JSON.parse(String(init?.body)) as { mutations: Array<{ client_seq: number; entity_id: string }> }
        pushes.push(body.mutations)
        const rejected = body.mutations.find((mutation) => mutation.entity_id === ids[0])
        return Response.json({
          applied: body.mutations.filter((mutation) => mutation !== rejected).map((mutation) => mutation.client_seq),
          conflicts: rejected ? [{ client_seq: rejected.client_seq, entity_id: rejected.entity_id, reason: 'conflict', winner_updated_at: '', winner_by: '', message: 'Rejected once' }] : [],
          cursor: 12,
        })
      }
      if (url.includes('/sync/pull')) return Response.json({ rows: [], cursor: 10, more: false })
      throw new Error(`Unexpected request ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    expect(await syncNow(), (await getSyncError()) ?? undefined).toBe('synced')
    expect(pushes).toHaveLength(2)
    expect(pushes[0]).toHaveLength(200)
    expect(pushes[1].map((mutation) => mutation.entity_id)).toEqual([ids[200]])
    expect(await pendingCount()).toBe(1)
    expect((await queuedChanges())[0]).toMatchObject({ entity_id: ids[0], rejected_reason: 'conflict' })
  })

  it('preserves app-version rejection from the initial snapshot', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'app_version', message: 'Update required' }, { status: 409 })))
    expect(await syncNow()).toBe('error')
    expect(getSyncStatus().state).toBe('app_version')
    expect(await getSyncError()).toContain('Update required')
  })
})
