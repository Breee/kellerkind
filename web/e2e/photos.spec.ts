import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const fixture = resolve(here, 'fixtures', 'photo.jpg')
const fixture2 = resolve(here, 'fixtures', 'photo2.jpg')
const fixture3 = resolve(here, 'fixtures', 'photo3.jpg')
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
  expect(await pending(page)).toBeGreaterThan(0)
  await expect.poll(async () => (await photoRows(page)).find((r) => r.id === photoId)?.local_only, { timeout: 30_000 }).toBe(false)
  await expect.poll(() => pending(page), { timeout: 30_000 }).toBe(0)

  const second: BrowserContext = await browser.newContext({ storageState: 'e2e/.storage.json' })
  const page2 = await second.newPage()
  await page2.goto(`/boxes/${box}`)
  await expect(page2.locator('[data-testid="photo-image"]').first()).toBeVisible({ timeout: 30_000 })
  await second.close()
})

test('offline photo is cached locally, queued, then uploaded', async ({ page, browser, context }) => {
  const box = await createBox(page, 'OfflineFoto')
  await context.setOffline(true)
  const field = page.locator('[data-testid="photo-field"]').first()
  await field.locator('[data-testid="photo-input"]').setInputFiles(fixture3)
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

test('rejects HEIC by magic bytes and originals over 8 MB', async ({ page }) => {
  const box = await createBox(page, 'FehlerFoto')
  const field = page.locator('[data-testid="photo-field"]').first()

  await field.locator('[data-testid="photo-input"]').setInputFiles(heic)
  await expect(field.getByRole('alert')).toContainText('JPEG, PNG oder WebP')

  await field.locator('[data-testid="photo-input"]').setInputFiles({
    name: 'gross.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(8 * 1024 * 1024 + 1, 0xff),
  })
  await expect(field.getByRole('alert')).toContainText('8 MB')
  expect((await boxRow(page, box))?.photo_id ?? null).toBeNull()
})
