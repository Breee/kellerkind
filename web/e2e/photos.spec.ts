import { expect, test, type BrowserContext, type Page } from './test'
import { dirname, resolve } from 'node:path'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { randomInt } from 'node:crypto'
import { deflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { addItem } from './helpers'

const here = dirname(fileURLToPath(import.meta.url))
const fixture = resolve(here, 'fixtures', 'photo.jpg')
const fixture2 = resolve(here, 'fixtures', 'photo2.jpg')
const heic = resolve(here, 'fixtures', 'fake.heic')

async function createBox(page: Page, name: string): Promise<string> {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill(name)
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  await page.getByRole('button', { name: 'Box bearbeiten' }).click()
  await expect(page.locator('[data-testid="photo-field"]').first()).toBeVisible()
  return new URL(page.url()).pathname.split('/').pop()!
}

interface PhotoRow { id: string; local_only: boolean; sha256: string; width: number; height: number }
interface BoxRow { id: string; photo_id: string | null }

function readStore<T>(page: Page, store: string): Promise<T[]> {
  return page.evaluate((name) => new Promise<T[]>((resolve, reject) => {
    const request = indexedDB.open('kellerkind-replica')
    request.onsuccess = () => {
      const all = request.result.transaction(name, 'readonly').objectStore(name).getAll()
      all.onsuccess = () => resolve(all.result as T[])
      all.onerror = () => reject(all.error)
    }
    request.onerror = () => reject(request.error)
  }), store)
}

async function boxRow(page: Page, id: string): Promise<BoxRow | undefined> {
  return (await readStore<BoxRow>(page, 'boxes')).find((row) => row.id === id)
}

async function photoRows(page: Page): Promise<PhotoRow[]> {
  return readStore<PhotoRow>(page, 'photos')
}

async function pending(page: Page): Promise<number> {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('kellerkind-replica')
    request.onsuccess = () => {
      const count = request.result.transaction('mutations', 'readonly').objectStore('mutations').count()
      count.onsuccess = () => resolve(count.result)
      count.onerror = () => reject(count.error)
    }
    request.onerror = () => reject(request.error)
  }))
}

test('photo is downscaled, EXIF-stripped, uploaded and fetched by a second device', async ({ page, browser }) => {
  const box = await createBox(page, 'Fotobox')
  const field = page.locator('[data-testid="photo-field"]').first()
  await field.locator('[data-testid="photo-input"]').setInputFiles(fixture)
  await expect(field.locator('[data-testid="photo-image"]')).toBeVisible()

  const photoId = (await boxRow(page, box))?.photo_id
  const row = (await photoRows(page)).find((row) => row.id === photoId)
  expect(row).toBeTruthy()
  expect(row!.sha256).toMatch(/^[0-9a-f]{64}$/)
  expect(Math.max(row!.width, row!.height)).toBeLessThanOrEqual(1600)
  // Online upload may already have finished here; the offline test covers the
  // queued state. The uploaded result and second-device read remain mandatory.
  await expect.poll(async () => (await photoRows(page)).find((r) => r.id === photoId)?.local_only, { timeout: 30_000 }).toBe(false)
  await expect.poll(() => pending(page), { timeout: 30_000 }).toBe(0)

  const second: BrowserContext = await browser.newContext({ storageState: 'e2e/.storage.json' })
  const page2 = await second.newPage()
  await page2.goto(`/boxes/${box}`)
  await expect(page2.locator('[data-testid="photo-image"]').first()).toBeVisible({ timeout: 30_000 })
  await second.close()
})


// A small PNG of one unique colour, so every run hashes to its own photo row.
function uniquePhoto(): { name: string; mimeType: string; buffer: Buffer } {
  const width = 8
  const height = 8
  const colour = [randomInt(256), randomInt(256), randomInt(256)]
  const raw = Buffer.concat(Array.from({ length: height }, () =>
    Buffer.concat([Buffer.from([0]), ...Array.from({ length: width }, () => Buffer.from(colour))])))
  const chunk = (type: string, body: Buffer): Buffer => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(body.length, 0)
    head.write(type, 4, 'ascii')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), body])), 0)
    return Buffer.concat([head, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ])
  return { name: 'offline.png', mimeType: 'image/png', buffer: png }
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
  }
  return (crc ^ 0xffffffff) >>> 0
}

test('offline photo is cached locally, queued, then uploaded', async ({ page, browser, context }) => {
  const box = await createBox(page, 'OfflineFoto')
  await context.setOffline(true)
  const field = page.locator('[data-testid="photo-field"]').first()
  // Unique pixels per run. saveEntityPhoto reuses a photo row with the same
  // sha256 (the server rejects a second row for one hash), and the sha is taken
  // from the re-encoded JPEG. A shared fixture would therefore reuse a row left
  // over from an earlier run, already uploaded, and the local marker never shows.
  await field.locator('[data-testid="photo-input"]').setInputFiles(uniquePhoto())
  await expect(field.locator('[data-testid="photo-image"]')).toBeVisible()
  await expect(field.locator('[data-testid="photo-local"]')).toBeVisible()
  expect(await pending(page)).toBeGreaterThan(0)

  const photoId = (await boxRow(page, box))?.photo_id
  await context.setOffline(false)
  await expect.poll(async () => (await photoRows(page)).find((r) => r.id === photoId)?.local_only, { timeout: 30_000 }).toBe(false)
  await expect.poll(() => pending(page), { timeout: 30_000 }).toBe(0)

  const second: BrowserContext = await browser.newContext({ storageState: 'e2e/.storage.json' })
  const page2 = await second.newPage()
  await page2.goto(`/boxes/${box}`)
  await expect(page2.locator('[data-testid="photo-image"]').first()).toBeVisible({ timeout: 30_000 })
  await second.close()
})

test('replaces and removes a photo', async ({ page }) => {
  const box = await createBox(page, 'WechselFoto')
  const field = page.locator('[data-testid="photo-field"]').first()
  await field.locator('[data-testid="photo-input"]').setInputFiles(fixture)
  await expect(field.locator('[data-testid="photo-image"]')).toBeVisible()
  const firstId = (await boxRow(page, box))?.photo_id
  const firstSha = (await photoRows(page)).find((row) => row.id === firstId)?.sha256
  expect(firstSha).toMatch(/^[0-9a-f]{64}$/)

  await field.locator('[data-testid="photo-input"]').setInputFiles(fixture2)
  await expect(field.locator('[data-testid="photo-image"]')).toBeVisible()
  await expect.poll(async () => (await photoRows(page)).find((row) => row.id === firstId)?.sha256)
    .not.toBe(firstSha)
  const secondId = (await boxRow(page, box))?.photo_id
  expect(secondId).toBe(firstId) // one photo row per box, id reused on replace

  await field.getByRole('button', { name: 'Foto entfernen' }).click()
  await expect(field.locator('[data-testid="photo-image"]')).toHaveCount(0)
  expect((await boxRow(page, box))?.photo_id ?? null).toBeNull()
})

interface MutationRow { entity: string; entity_id: string; payload: { photo_id?: string } }

test('WebKit-style canvas EXIF is removed before hash and server upload', async ({ page }) => {
  const box = await createBox(page, 'SafariFoto')
  await page.evaluate(() => {
    const original = OffscreenCanvas.prototype.convertToBlob
    OffscreenCanvas.prototype.convertToBlob = async function (...args) {
      const blob = await original.apply(this, args)
      const bytes = new Uint8Array(await blob.arrayBuffer())
      const exif = Uint8Array.from([0xff, 0xe1, 0, 16, 69, 120, 105, 102, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8])
      return new Blob([bytes.subarray(0, 2), exif, bytes.subarray(2)], { type: 'image/jpeg' })
    }
  })
  const field = page.locator('[data-testid="photo-field"]').first()
  await field.locator('[data-testid="photo-input"]').setInputFiles(uniquePhoto())
  await expect(field.locator('[data-testid="photo-image"]')).toBeVisible()
  const photoId = (await boxRow(page, box))?.photo_id!
  await expect.poll(async () => (await photoRows(page)).find((row) => row.id === photoId)?.local_only).toBe(false)
  await expect.poll(() => pending(page)).toBe(0)
  const row = (await photoRows(page)).find((row) => row.id === photoId)!
  const bytes = await page.evaluate(async (sha) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('kellerkind-replica')
      request.onsuccess = () => resolve(request.result)
    })
    const blob = await new Promise<Blob>((resolve) => {
      const request = db.transaction('photoBlobs').objectStore('photoBlobs').get(sha)
      request.onsuccess = () => resolve(request.result.blob)
    })
    return [...new Uint8Array(await blob.arrayBuffer())]
  }, row.sha256)
  expect(bytes[2]).toBe(0xff)
  expect(bytes[3]).not.toBe(0xe1)
})

test('blocked photo offers diagnostics, retry, replacement and confirmed discard', async ({ page }) => {
  const box = await createBox(page, 'BlockiertesFoto')
  await page.getByTestId('box-sheet').getByRole('button', { name: 'Schließen', exact: true }).click()
  await addItem(page, 'Unabhängige Änderung')
  await expect.poll(() => pending(page)).toBe(0)
  await page.getByRole('button', { name: 'Box bearbeiten' }).click()
  const field = page.locator('[data-testid="photo-field"]').first()
  await expect(field).toBeVisible()
  let reject = true
  await page.route('**/api/photos/*', async (route) => {
    if (reject) await route.fulfill({ status: 400, contentType: 'application/json', headers: { 'X-Request-Id': 'req-e2e' }, body: JSON.stringify({ error: 'invalid', message: 'Photos must have EXIF stripped before upload.' }) })
    else await route.continue()
  })
  await field.locator('[data-testid="photo-input"]').setInputFiles(uniquePhoto())
  await expect(field.locator('[data-testid="photo-image"]')).toBeVisible()
  const photoId = (await boxRow(page, box))?.photo_id!
  const sha256 = (await photoRows(page)).find((row) => row.id === photoId)?.sha256!
  const queuedBefore = await readStore<MutationRow>(page, 'mutations')
  expect(queuedBefore).toHaveLength(2)
  await page.getByTestId('box-sheet').getByRole('button', { name: 'Schließen', exact: true }).click()
  await page.getByTestId('item-row').getByRole('button', { name: 'Menge erhöhen' }).click()
  await expect.poll(() => pending(page)).toBe(3)
  expect((await readStore<MutationRow>(page, 'mutations')).slice(0, 2)).toEqual(queuedBefore)
  expect((await readStore<MutationRow>(page, 'mutations')).at(-1)).toMatchObject({ entity: 'item', payload: { name: 'Unabhängige Änderung', quantity: 2 } })
  await expect.poll(async () => (await readStore<MutationRow>(page, 'mutations')).map((row) => row.entity)).toEqual(['photo', 'box'])
  await page.reload()
  await expect(page.getByTestId('pending-bubble')).toBeVisible()
  await page.getByTestId('pending-bubble').click()
  const blocked = page.locator(`[data-testid="blocked-photo"][data-photo-id="${photoId}"]`)
  await expect(blocked.getByTestId('photo-diagnostic')).toContainText('http_status: 400')
  await expect(blocked.getByTestId('photo-diagnostic')).toContainText('request_id: req-e2e')
  await expect(blocked.getByTestId('photo-diagnostic')).toContainText('code: invalid')
  await expect(blocked.getByTestId('photo-diagnostic')).toContainText(photoId)
  await page.reload()
  await page.getByTestId('pending-bubble').click()
  await expect(page.getByTestId('blocked-photo').getByRole('alert')).toContainText('EXIF')

  await page.getByTestId('blocked-photo').getByRole('button', { name: 'Erneut versuchen' }).click()
  await expect(page.getByTestId('blocked-photo').getByTestId('photo-diagnostic')).toContainText('http_status: 400')
  expect(await readStore<MutationRow>(page, 'mutations')).toEqual(queuedBefore)
  expect(await readStore<PhotoRow>(page, 'photoBlobs')).toEqual(expect.arrayContaining([expect.objectContaining({ sha256 })]))
  await page.getByTestId('blocked-photo').getByRole('button', { name: 'Foto ersetzen' }).click()
  await page.getByTestId('replace-photo-input').setInputFiles(uniquePhoto())
  reject = false
  await page.getByTestId('blocked-photo').getByRole('button', { name: 'Erneut versuchen' }).click()
  await expect.poll(async () => (await photoRows(page)).find((row) => row.id === photoId)?.local_only).toBe(false)
  await expect.poll(() => pending(page)).toBe(0)
  expect((await boxRow(page, box))?.photo_id).toBe(photoId)

  await page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('kellerkind-replica')
      request.onsuccess = () => resolve(request.result)
    })
    const tx = db.transaction(['photoBlobs', 'photos'], 'readwrite')
    const photo = await new Promise<Record<string, unknown>>((resolve) => {
      const request = tx.objectStore('photos').get(id)
      request.onsuccess = () => resolve(request.result)
    })
    tx.objectStore('photos').put({ ...photo, local_only: true })
    tx.objectStore('photoBlobs').delete(String(photo.sha256))
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve() })
  }, photoId)
  await page.reload()
  await page.getByTestId('pending-bubble').click()
  await expect(page.getByTestId('blocked-photo').getByRole('alert')).toContainText('lokale Fotodatei fehlt')
  await page.getByTestId('blocked-photo').getByRole('button', { name: 'Foto verwerfen' }).click()
  await expect(page.getByTestId('confirm-note')).toContainText('Nur das Foto wird entfernt')
  await page.getByTestId('confirm-yes').click()
  await expect.poll(() => pending(page)).toBe(0)
  expect((await boxRow(page, box))?.photo_id ?? null).toBeNull()
  const mutations = await readStore<MutationRow>(page, 'mutations')
  expect(mutations.every((row) => row.payload.photo_id !== photoId)).toBe(true)
})

test('rejects HEIC by magic bytes and originals over 64 MB', async ({ page }) => {
  const box = await createBox(page, 'FehlerFoto')
  const field = page.locator('[data-testid="photo-field"]').first()

  await field.locator('[data-testid="photo-input"]').setInputFiles(heic)
  await expect(field.getByRole('alert')).toContainText('JPEG, PNG oder WebP')

  const large = resolve(mkdtempSync(resolve(tmpdir(), 'kellerkind-photo-')), 'gross.jpg')
  writeFileSync(large, Buffer.alloc(64 * 1024 * 1024 + 1, 0xff))
  await field.locator('[data-testid="photo-input"]').setInputFiles(large)
  await expect(field.getByRole('alert')).toContainText('64 MB')
  expect((await boxRow(page, box))?.photo_id ?? null).toBeNull()
})
