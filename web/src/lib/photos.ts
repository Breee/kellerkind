import { useEffect, useState } from 'react'
import { monotonicFactory } from 'ulid'
import { ApiError, APP_VERSION, CLIENT_HEADER, responseError } from './api'
import { localeTag, t } from './i18n'
import {
  PhotoTooLargeError, UnsupportedImageError, UnsupportedImageTypeError, ingestPhoto,
} from './ingest'
import { reportWriteError } from '@/replica/sync'
import { stripJPEGMetadata } from './jpegMetadata'
import {
  clearPhotoFailure, dbPromise, deletePhotoBlob, getPhotoBlob, getRow, listPhotoFailures, listRows, markPhotoUploaded,
  putPhotoBlob, resolveBlockedPhoto, sanitizePhotoBlob, setPhotoFailure, writeBatch, type WriteEntry,
} from '@/replica/db'
import { notifyLocalWrite } from '@/replica/sync'
import type { BoxRow, ItemRow, PhotoRow } from '@/replica/types'

const ulid = monotonicFactory()

export { ingestPhoto }

export function photoErrorMessage(error: unknown): string {
  if (error instanceof PhotoTooLargeError) return t('photos.error.size')
  if (error instanceof UnsupportedImageTypeError) return t('photos.error.type')
  if (error instanceof UnsupportedImageError) return t('photos.error.decode')
  if (error instanceof Error && error.name === 'QuotaExceededError') return t('photos.error.quota')
  return error instanceof Error && error.message ? error.message : t('photos.error.decode')
}

// photo_id is the ULID of the photo row (KK-DM-07); sha256 is the blob key.
// The photo row and the referring box/item are written in one transaction.
export async function saveEntityPhoto(
  entity: 'box' | 'item', id: string, stored: StoredPhoto | null, removedId?: string,
): Promise<void> {
  const entries: WriteEntry[] = []
  const rows = await listRows<PhotoRow>('photo')
  const removedRow = rows.find((row) => row.id === removedId)
  if (stored) {
    // Reuse a row for identical bytes (server rejects a second row with the
    // same sha256) and reuse the id on replace to avoid a delete/reference race.
    const byHash = rows.find((row) => !row.deleted_at && row.sha256 === stored.sha256)
    const rowId = byHash?.id ?? removedRow?.id ?? stored.id
    if (!byHash) {
      entries.push({ entity: 'photo', id: rowId, payload: {
        sha256: stored.sha256, mime: 'image/jpeg', width: stored.width,
        height: stored.height, bytes: stored.bytes, local_only: true,
      } })
    }
    entries.push({ entity, id, payload: { photo_id: rowId } })
  } else {
    entries.push({ entity, id, payload: { photo_id: null } })
    if (removedRow) {
      entries.push({ entity: 'photo', id: removedRow.id, op: 'delete', payload: {} })
    }
  }
  await writeBatch(entries)
  if (removedRow && stored && removedRow.sha256 !== stored.sha256) {
    await deletePhotoIfUnused(removedRow.sha256)
  }
  await notifyLocalWrite()
}

export async function deletePhotoIfUnused(sha256: string): Promise<void> {
  const [rows, boxes, items] = await Promise.all([
    listRows<PhotoRow>('photo'),
    listRows<BoxRow>('box'),
    listRows<ItemRow>('item'),
  ])
  const referenced = rows.some((row) => row.sha256 === sha256 && !row.deleted_at)
    || boxes.some((row) => row.photo_id === rows.find((p) => p.sha256 === sha256)?.id)
    || items.some((row) => row.photo_id === rows.find((p) => p.sha256 === sha256)?.id)
  if (!referenced) await deletePhotoBlob(sha256)
}

export interface StoredPhoto {
  // ULID of the photo row, used as box/item photo_id.
  id: string
  sha256: string
  width: number
  height: number
  bytes: number
}

// Ingest, downscale, strip EXIF, hash and cache the blob locally. The caller
// writes the photo row and the referring entity in the SAME replica write.
export async function ingestAndStore(file: File): Promise<StoredPhoto> {
  const result = await ingestPhoto(file)
  try {
    await putPhotoBlob(result.sha256, result.blob)
  } catch (error) {
    reportWriteError(error)
    throw error
  }
  return {
    id: ulid(),
    sha256: result.sha256,
    width: result.width,
    height: result.height,
    bytes: result.blob.size,
  }
}

// A newly activated build gets one recovery pass over retained photo failures.
// The version marker is replica state, so reloads cannot create a retry storm.
export async function recoverPhotosForVersion(): Promise<void> {
  const db = await dbPromise
  if ((await db.get('meta', 'photo_recovery_version'))?.value === APP_VERSION) return
  const retryIds = (await listPhotoFailures()).map((failure) => failure.id)
  await db.put('meta', { key: 'photo_recovery_version', value: APP_VERSION })
  if (retryIds.length > 0) await uploadPendingPhotos(retryIds)
}

// KK-SYNC-06: upload bytes before the mutations that reference the photo row.
// A recorded failure waits for an explicit retry instead of retrying every sync.
export async function uploadPendingPhotos(retryIds: string[] = []): Promise<Set<string>> {
  const blocked = new Set<string>()
  const rows = await listRows<PhotoRow>('photo')
  const failed = new Set((await listPhotoFailures()).map((failure) => failure.id))
  for (const row of rows) {
    if (!row.local_only || row.deleted_at) continue
    if (failed.has(row.id) && !retryIds.includes(row.id)) { blocked.add(row.id); continue }
    const storedBlob = await getPhotoBlob(row.sha256)
    if (!storedBlob) {
      blocked.add(row.id)
      await setPhotoFailure({ id: row.id, sha256: row.sha256, kind: 'missing_blob',
        message: t('photos.error.missingBlob'), at: new Date().toISOString() })
      continue
    }
    let sha256 = row.sha256
    let blob = storedBlob
    if (retryIds.includes(row.id)) {
      try {
        const clean = await stripJPEGMetadata(blob)
        if (clean.size !== blob.size) {
          blob = clean
          const digest = await crypto.subtle.digest('SHA-256', await clean.arrayBuffer())
          sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
          await sanitizePhotoBlob(row.id, row.sha256, sha256, clean.size, clean)
        }
      } catch (error) {
        blocked.add(row.id)
        await setPhotoFailure({ id: row.id, sha256: row.sha256, kind: 'upload',
          message: photoErrorMessage(error), at: new Date().toISOString() })
        continue
      }
    }
    let response: Response
    try {
      response = await fetch(`/api/photos/${sha256}`, {
        method: 'PUT', credentials: 'include', body: blob,
        headers: { 'Content-Type': 'image/jpeg', 'X-Kellerkind-Client': CLIENT_HEADER, 'Accept-Language': localeTag() },
      })
    } catch {
      blocked.add(row.id)
      await setPhotoFailure({ id: row.id, sha256: row.sha256, kind: 'upload',
        message: t('photos.error.network'), status: 0, code: 'offline', at: new Date().toISOString() })
      throw new ApiError(t('photos.error.upload'), 0, 'offline')
    }
    if (!response.ok && response.status !== 204) {
      const error = await responseError(response)
      if (error.status === 401 || (error.status === 409 && error.code === 'app_version')) throw error
      blocked.add(row.id)
      await setPhotoFailure({ id: row.id, sha256: row.sha256, kind: 'upload',
        message: error.message, requestId: error.requestId, status: error.status, code: error.code,
        at: new Date().toISOString() })
      continue
    }
    await markPhotoUploaded(row.id, sha256)
  }
  return blocked
}

export async function retryPhoto(id: string): Promise<void> {
  await clearPhotoFailure(id)
  await uploadPendingPhotos([id])
  await notifyLocalWrite()
}

export async function replaceBlockedPhoto(id: string, stored: StoredPhoto): Promise<void> {
  const row = await getRow<PhotoRow>('photo', id)
  await resolveBlockedPhoto(id, stored)
  if (row && row.sha256 !== stored.sha256) await deletePhotoIfUnused(row.sha256)
  await notifyLocalWrite()
}

export async function discardBlockedPhoto(id: string): Promise<void> {
  const row = await getRow<PhotoRow>('photo', id)
  await resolveBlockedPhoto(id, null)
  if (row) await deletePhotoIfUnused(row.sha256)
  await notifyLocalWrite()
}

const urls = new Map<string, string>()
const inFlight = new Map<string, Promise<string | null>>()

// F13-04/F13-06: no public URL. Fetch only when a component actually renders
// the photo, and keep the bytes in IndexedDB for the next offline visit.
export async function loadPhotoUrl(sha256: string): Promise<string | null> {
  const cached = urls.get(sha256)
  if (cached) return cached
  const pending = inFlight.get(sha256)
  if (pending) return pending

  const task = (async () => {
    let blob = await getPhotoBlob(sha256)
    if (!blob) {
      const response = await fetch(`/api/photos/${sha256}`, {
        credentials: 'include',
        headers: { 'X-Kellerkind-Client': CLIENT_HEADER, 'Accept-Language': localeTag() },
      })
      if (!response.ok) return null
      blob = await response.blob()
      try {
        await putPhotoBlob(sha256, blob)
      } catch (error) {
        reportWriteError(error)
      }
    }
    const url = URL.createObjectURL(blob)
    urls.set(sha256, url)
    return url
  })()
  inFlight.set(sha256, task)
  try {
    return await task
  } finally {
    inFlight.delete(sha256)
  }
}

// A box/item stores a photo ULID; the row carries the sha256 blob key.
export function usePhotoUrl(photoId?: string | null, unsavedSha?: string): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!photoId) { setUrl(null); return }
    let active = true
    void getRow<PhotoRow>('photo', photoId)
      .then((row) => (row ? loadPhotoUrl(row.sha256) : unsavedSha ? loadPhotoUrl(unsavedSha) : null))
      .then((next) => { if (active) setUrl(next) })
    return () => { active = false }
  }, [photoId, unsavedSha])
  return url
}
