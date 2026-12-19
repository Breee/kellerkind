import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  dbPromise, getPhotoBlob, getRow, initReplica, listPhotoFailures, putPhotoBlob,
  resolveBlockedPhoto, setPhotoFailure, writeBatch, writeEntity,
} from './db'
import { pendingMutations } from './queue'
import { recoverPhotosForVersion, replaceBlockedPhoto, uploadPendingPhotos } from '@/lib/photos'
import type { BoxRow, PhotoRow } from './types'

const sha = 'a'.repeat(64)
const replacementSha = 'b'.repeat(64)
const replacement = { sha256: replacementSha, width: 100, height: 80, bytes: 4 }

describe('blocked photo queue', () => {
  beforeEach(async () => {
    const db = await dbPromise
    await Promise.all((['sections', 'locations', 'codes', 'boxes', 'items', 'photos', 'mutations', 'meta', 'scans', 'photoBlobs', 'photoFailures', 'serverRows'] as const)
      .map((store) => db.clear(store)))
    await initReplica()
  })
  afterEach(() => { vi.unstubAllGlobals() })

  async function fixture() {
    const boxId = await writeEntity('box', { name: 'preserve me' })
    const photoId = await writeEntity('photo', {
      sha256: sha, mime: 'image/jpeg', width: 100, height: 80, bytes: 4, local_only: true,
    })
    await writeBatch([{ entity: 'box', id: boxId, payload: { photo_id: photoId } }])
    const unrelatedId = await writeEntity('item', { name: 'later independent edit', box_id: boxId })
    return { boxId, photoId, unrelatedId }
  }

  it('continues independent mutations but holds the photo and later writes to its entity', async () => {
    const { boxId, photoId, unrelatedId } = await fixture()
    await writeBatch([{ entity: 'box', id: boxId, payload: { name: 'do not overtake' } }])
    await setPhotoFailure({ id: photoId, sha256: sha, kind: 'upload', message: 'bad JPEG', at: new Date().toISOString() })
    const pending = await pendingMutations(200, new Set([photoId]))
    expect(pending.some((row) => row.entity_id === unrelatedId)).toBe(true)
    expect(pending.some((row) => row.entity_id === photoId)).toBe(false)
    expect(pending.some((row) => row.entity_id === boxId)).toBe(false)
  })

  it('keeps an earlier entity mutation queued when a later photo blocks it', async () => {
    const { boxId, photoId } = await fixture()
    await setPhotoFailure({ id: photoId, sha256: sha, kind: 'upload', message: 'bad JPEG', at: new Date().toISOString() })
    expect((await pendingMutations(1, new Set([photoId]))).some((row) => row.entity_id === boxId)).toBe(false)
    expect((await pendingMutations(1, new Set([photoId]))).some((row) => row.entity_id === boxId)).toBe(false)
  })

  it('stores the sanitized server response and continues with the next photo', async () => {
    const { photoId } = await fixture()
    await putPhotoBlob(sha, new Blob(['bad'], { type: 'image/jpeg' }))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: 'invalid', message: 'The body could not be decoded as JPEG.',
    }), { status: 400, headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req-test' } })))
    const blocked = await uploadPendingPhotos()
    expect(blocked).toEqual(new Set([photoId]))
    expect(await listPhotoFailures()).toEqual([expect.objectContaining({
      id: photoId, sha256: sha, status: 400, code: 'invalid', requestId: 'req-test',
      message: 'The body could not be decoded as JPEG.',
    })])
  })

  it('turns a missing blob into an actionable durable failure', async () => {
    const { photoId } = await fixture()
    expect(await uploadPendingPhotos()).toEqual(new Set([photoId]))
    expect(await listPhotoFailures()).toEqual([expect.objectContaining({ id: photoId, kind: 'missing_blob' })])
  })

  it('does not clear or unblock a failed explicit retry', async () => {
    const { photoId } = await fixture()
    await putPhotoBlob(sha, new Blob([Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 0xff, 0xd9])], { type: 'image/jpeg' }))
    await setPhotoFailure({ id: photoId, sha256: sha, kind: 'upload', message: 'original failure', at: new Date().toISOString() })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: 'invalid', message: 'still rejected',
    }), { status: 400, headers: { 'Content-Type': 'application/json' } })))
    expect(await uploadPendingPhotos([photoId])).toEqual(new Set([photoId]))
    expect((await listPhotoFailures())[0]).toMatchObject({ id: photoId, message: 'still rejected' })
    expect((await getPhotoBlob(sha))?.size).toBeGreaterThan(0)
    expect((await pendingMutations(200, new Set([photoId]))).map((row) => row.entity)).toEqual(['item'])
  })

  it('sanitizes a blocked WebKit JPEG on explicit retry without losing queued data', async () => {
    const { boxId, photoId, unrelatedId } = await fixture()
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 12, 69, 120, 105, 102, 0, 0, 1, 2, 3, 4,
      0xff, 0xda, 0, 2, 1, 2, 0xff, 0xd9])
    await putPhotoBlob(sha, new Blob([jpeg], { type: 'image/jpeg' }))
    await setPhotoFailure({ id: photoId, sha256: sha, kind: 'upload', message: 'EXIF', at: new Date().toISOString() })
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await uploadPendingPhotos([photoId])).toEqual(new Set())
    const row = await getRow<PhotoRow>('photo', photoId)
    const expected = await crypto.subtle.digest('SHA-256', Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 0xff, 0xd9]))
    const cleanSha = [...new Uint8Array(expected)].map((b) => b.toString(16).padStart(2, '0')).join('')
    expect(row).toMatchObject({ sha256: cleanSha, local_only: false })
    expect(fetchMock.mock.calls[0][0]).toBe(`/api/photos/${cleanSha}`)
    expect(await getPhotoBlob(sha)).toBeDefined()
    expect(await getPhotoBlob(cleanSha)).toBeDefined()
    expect((await pendingMutations(200)).find((m) => m.entity_id === photoId)?.payload).toMatchObject({ sha256: cleanSha })
    expect(await getRow<BoxRow>('box', boxId)).toMatchObject({ photo_id: photoId })
    expect((await pendingMutations(200)).some((m) => m.entity_id === unrelatedId)).toBe(true)
    expect(await listPhotoFailures()).toEqual([])
  })

  it('keeps a blocked photo unchanged when sanitized bytes belong to another photo', async () => {
    const { photoId } = await fixture()
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 4, 1, 2, 0xff, 0xda, 0, 2, 1, 2, 0xff, 0xd9])
    const clean = Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 0xff, 0xd9])
    const digest = await crypto.subtle.digest('SHA-256', clean)
    const collision = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
    await putPhotoBlob(sha, new Blob([jpeg], { type: 'image/jpeg' }))
    await putPhotoBlob(collision, new Blob([clean], { type: 'image/jpeg' }))
    const otherId = await writeEntity('photo', { sha256: collision, local_only: false })
    expect(await uploadPendingPhotos([photoId])).toEqual(new Set([photoId]))
    expect(await getRow<PhotoRow>('photo', photoId)).toMatchObject({ sha256: sha, local_only: true })
    expect(await getPhotoBlob(sha)).toBeDefined()
    expect((await pendingMutations(200, new Set([photoId]))).find((m) => m.entity_id === otherId)?.payload.sha256).toBe(collision)
    expect((await listPhotoFailures())[0].message).toContain('already exists')
  })

  it('retries a retained photo failure only once per app version', async () => {
    const { photoId } = await fixture()
    const jpeg = new Blob([Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 2, 0xff, 0xd9])], { type: 'image/jpeg' })
    await putPhotoBlob(sha, jpeg)
    await setPhotoFailure({ id: photoId, sha256: sha, kind: 'upload', message: 'old failure', at: new Date().toISOString() })
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'invalid', message: 'still rejected' }), { status: 400, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)
    await recoverPhotosForVersion()
    await recoverPhotosForVersion()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect((await listPhotoFailures())[0].message).toBe('still rejected')
    expect(await getPhotoBlob(sha)).toBeDefined()
  })

  it('replaces an acknowledged photo atomically without dropping its entity edits', async () => {
    const { boxId, photoId, unrelatedId } = await fixture()
    await putPhotoBlob(replacementSha, new Blob(['new bytes'], { type: 'image/jpeg' }))
    await replaceBlockedPhoto(photoId, { id: photoId, ...replacement })
    expect(await getRow<PhotoRow>('photo', photoId)).toMatchObject(replacement)
    expect(await getRow<BoxRow>('box', boxId)).toMatchObject({ photo_id: photoId })
    const pending = await pendingMutations(200)
    expect(pending.filter((row) => row.entity === 'photo' && row.entity_id === photoId)).toHaveLength(1)
    expect(pending.filter((row) => row.entity === 'box' && row.entity_id === boxId)).toHaveLength(1)
    expect(pending.some((row) => row.entity_id === unrelatedId)).toBe(true)
  })

  it('replaces bytes and collapses affected entity writes without dropping unrelated edits', async () => {
    const { boxId, photoId, unrelatedId } = await fixture()
    await writeBatch([{ entity: 'box', id: boxId, payload: { name: 'latest name' } }])
    await resolveBlockedPhoto(photoId, replacement)
    expect(await getRow<PhotoRow>('photo', photoId)).toMatchObject(replacement)
    const pending = await pendingMutations(200)
    const photoWrites = pending.filter((row) => row.entity === 'photo' && row.entity_id === photoId)
    const boxWrites = pending.filter((row) => row.entity === 'box' && row.entity_id === boxId)
    expect(photoWrites).toHaveLength(1)
    expect(photoWrites[0].payload.sha256).toBe(replacementSha)
    expect(boxWrites).toHaveLength(1)
    expect(boxWrites[0].payload).toMatchObject({ name: 'latest name', photo_id: photoId })
    expect(photoWrites[0].client_seq).toBeLessThan(boxWrites[0].client_seq)
    expect(pending.some((row) => row.entity_id === unrelatedId)).toBe(true)
  })

  it('discard clears all affected references and keeps the box and unrelated edit', async () => {
    const { boxId, photoId, unrelatedId } = await fixture()
    await resolveBlockedPhoto(photoId, null)
    expect(await getRow<BoxRow>('box', boxId)).toMatchObject({ name: 'preserve me', photo_id: null, deleted_at: null })
    expect((await getRow<PhotoRow>('photo', photoId))?.deleted_at).not.toBeNull()
    const pending = await pendingMutations(200)
    expect(pending.filter((row) => row.entity_id === boxId).every((row) => row.payload.photo_id !== photoId)).toBe(true)
    const boxSeq = Math.max(...pending.filter((row) => row.entity_id === boxId).map((row) => row.client_seq))
    const photoDelete = pending.find((row) => row.entity === 'photo' && row.entity_id === photoId)
    expect(photoDelete?.op).toBe('delete')
    expect(photoDelete!.client_seq).toBeGreaterThan(boxSeq)
    expect(pending.some((row) => row.entity_id === unrelatedId)).toBe(true)
  })
})
