import { expect, test, type BrowserContext, type Page } from './test'
import { addItem } from './helpers'

const CODE = '7K3M9QX2AB'

async function count(page: Page, store: string): Promise<number> {
  return page.evaluate(async (name) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('kellerkind-replica')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    return new Promise<number>((resolve, reject) => {
      const request = db.transaction(name, 'readonly').objectStore(name).count()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }, store)
}

async function putCode(page: Page, boxId: string | null): Promise<void> {
  await page.evaluate(async ({ code, box }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('kellerkind-replica')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const now = new Date().toISOString()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('codes', 'readwrite')
      tx.objectStore('codes').put({
        id: '01ZZZZZZZZZZZZZZZZZZZZZZZZZ', code, box_id: box, batch_id: null, retired_at: null,
        created_at: now, updated_at: now, updated_by: '01YYYYYYYYYYYYYYYYYYYYYYYYY',
        server_seq: 0, deleted_at: null,
      })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  }, { code: CODE, box: boxId })
}

async function boxIdFromUrl(page: Page): Promise<string> {
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  return new URL(page.url()).pathname.split('/').pop()!
}

async function createBox(page: Page, name: string): Promise<string> {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill(name)
  await page.getByRole('button', { name: 'Speichern' }).last().click()
  return boxIdFromUrl(page)
}


test('two browsers converge when a remote item commits below a local push cursor', async ({ page, context, browser }) => {
  const name = `Concurrent ${Date.now()}`
  const boxId = await createBox(page, name)
  await addItem(page, 'Local offline item')
  await expect.poll(() => count(page, 'mutations')).toBe(0)

  const otherContext = await browser.newContext({ storageState: 'e2e/.storage.json' })
  const other = await otherContext.newPage()
  try {
    await other.goto(`/boxes/${boxId}`)
    await expect(other.getByTestId('item-row').filter({ hasText: 'Local offline item' })).toBeVisible()
    await expect.poll(() => count(other, 'mutations')).toBe(0)

    await context.setOffline(true)
    await addItem(page, 'Created while offline')
    await addItem(other, 'Created by the other admin')
    await expect.poll(() => count(other, 'mutations')).toBe(0)

    await context.setOffline(false)
    await expect(page.getByTestId('item-row').filter({ hasText: 'Created by the other admin' })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('item-row').filter({ hasText: 'Created while offline' })).toBeVisible()
    await expect.poll(() => count(page, 'mutations')).toBe(0)
  } finally {
    await context.setOffline(false)
    await otherContext.close()
  }
})

test.beforeEach(async ({ page }) => {
  await page.goto('/scan')
  await expect(page.locator('header')).toBeVisible()
})

test('offline creates queue, then sync to a second context', async ({ page, context, browser }) => {
  await expect.poll(() => count(page, 'mutations')).toBe(0)

  await page.goto('/more/settings')
  await page.getByRole('button', { name: 'Kategorie hinzufügen' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Tools')
  await page.getByRole('button', { name: 'Speichern' }).last().click()
  await expect(page.locator('[data-testid="section-row"]').filter({ hasText: 'Tools' })).toBeVisible()

  // The server keeps state across repeats of this test, so use a room name per run.
  const room = `Keller ${Date.now()}`
  await page.goto('/plan')
  await page.getByTestId('room-add').getByRole('textbox').fill(room)
  await page.getByRole('button', { name: 'Raum hinzufügen' }).click()
  await expect(page).toHaveURL(/\/plan\/[0-9A-Z]{26}/)
  await expect(page.getByTestId('plan-step-shelf')).toBeVisible()
  await page.goto('/plan')
  await expect(page.getByTestId('plan-site')).toContainText('Zuhause')
  await expect(page.getByTestId('plan-link').filter({ hasText: room })).toBeVisible()

  const box = await createBox(page, 'Testbox')
  await addItem(page, 'Milch')
  await expect.poll(() => count(page, 'mutations'), { timeout: 30_000 }).toBe(0)

  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('header')).toBeVisible()
  await addItem(page, 'Brot offline')
  expect(await count(page, 'mutations')).toBeGreaterThan(0)
  await expect(page.getByTestId('pending-bubble')).toBeVisible()

  await context.setOffline(false)
  await expect.poll(() => count(page, 'mutations'), { timeout: 30_000 }).toBe(0)

  const second: BrowserContext = await browser.newContext({ storageState: 'e2e/.storage.json' })
  const page2 = await second.newPage()
  await page2.goto(`/boxes/${box}`)
  await expect(page2.locator('[data-testid="item-row"]').filter({ hasText: 'Brot offline' })).toBeVisible({ timeout: 30_000 })
  await second.close()
})

test('LWW conflict toast names the winner and keeps the queue moving', async ({ page }) => {
  const box = await createBox(page, 'ConflictBox')
  await expect.poll(() => count(page, 'mutations')).toBe(0)
  await page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('kellerkind-replica')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const info = await new Promise<{ client: string; seq: number; row: object }>((resolve, reject) => {
      const tx = db.transaction(['meta', 'boxes'], 'readonly')
      const client = tx.objectStore('meta').get('client_id')
      const seq = tx.objectStore('meta').get('nextSeq')
      const row = tx.objectStore('boxes').get(id)
      tx.oncomplete = () => resolve({
        client: (client.result as { value: string }).value,
        seq: Number((seq.result as { value: number } | undefined)?.value ?? 1),
        row: row.result as object,
      })
      tx.onerror = () => reject(tx.error)
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('mutations', 'readwrite')
      tx.objectStore('mutations').put({
        client_seq: info.seq + 500,
        client_id: info.client,
        entity: 'box', entity_id: id, op: 'upsert',
        payload: { ...info.row, name: 'Stale name' },
        occurred_at: '2020-01-01T00:00:00Z',
      })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  }, box)
  await page.reload()
  const toast = page.locator('[data-testid="conflict-toast"]')
  await expect(toast).toBeVisible({ timeout: 30_000 })
  await expect(toast).toContainText('bree')
  await expect.poll(() => count(page, 'mutations')).toBe(0)
})

test('rejected item does not block later writes and has copyable details', async ({ page, context, browser }) => {
  const box = await createBox(page, `Rejected ${Date.now()}`)
  await expect.poll(() => count(page, 'mutations')).toBe(0)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await context.setOffline(true)
  await page.goto(`/boxes/${box}`)
  await addItem(page, `Keep after rejection ${Date.now()}`)
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('kellerkind-replica')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const info = await new Promise<{ client: string; seq: number }>((resolve, reject) => {
      const tx = db.transaction('meta', 'readonly')
      const client = tx.objectStore('meta').get('client_id')
      const seq = tx.objectStore('meta').get('nextSeq')
      tx.oncomplete = () => resolve({ client: (client.result as { value: string }).value, seq: Number((seq.result as { value: number }).value) })
      tx.onerror = () => reject(tx.error)
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['mutations', 'meta'], 'readwrite')
      tx.objectStore('mutations').put({
        client_seq: info.seq, client_id: info.client, entity: 'item', entity_id: '01ZZZZZZZZZZZZZZZZZZZZZZZZ',
        op: 'upsert', payload: { box_id: 'invalid', name: 'Invalid item', quantity: 1, unit: 'pcs' },
        occurred_at: new Date().toISOString(),
      })
      tx.objectStore('meta').put({ key: 'nextSeq', value: info.seq + 1 })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  })
  await context.setOffline(false)
  await expect(page.getByTestId('sync-degraded')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('sync-error-details')).toContainText('Artikel: An item needs a valid box_id.')
  await expect.poll(() => count(page, 'mutations')).toBe(1)
  await page.getByTestId('sync-error-indicator').waitFor()
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: 'Fehlerdetails kopieren' }).click()
  await expect(page.getByRole('button', { name: 'Fehlerdetails kopiert.' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Artikel: An item needs a valid box_id.')
  await page.reload()
  await expect(page.getByTestId('sync-error-details')).toContainText('Artikel: An item needs a valid box_id.')
  await page.getByRole('button', { name: 'Synchronisierungsfehler ausblenden' }).click()
  await expect(page.getByTestId('sync-degraded')).not.toBeVisible()
  await page.reload()
  await expect(page.getByTestId('sync-degraded')).not.toBeVisible()
  const second = await browser.newContext({ storageState: 'e2e/.storage.json' })
  const page2 = await second.newPage()
  await page2.goto(`/boxes/${box}`)
  await expect(page2.getByTestId('item-row')).toContainText('Keep after rejection')
  await second.close()
})

test('a rejection in the first batch does not stop mutation 201', async ({ page, context, browser }) => {
  const box = await createBox(page, `Batch ${Date.now()}`)
  await expect.poll(() => count(page, 'mutations')).toBe(0)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await context.setOffline(true)
  await page.goto(`/boxes/${box}`)
  await page.evaluate(async (boxId) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('kellerkind-replica')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const info = await new Promise<{ client: string; seq: number }>((resolve, reject) => {
      const tx = db.transaction('meta', 'readonly')
      const client = tx.objectStore('meta').get('client_id')
      const seq = tx.objectStore('meta').get('nextSeq')
      tx.oncomplete = () => resolve({ client: (client.result as { value: string }).value, seq: Number((seq.result as { value: number }).value) })
      tx.onerror = () => reject(tx.error)
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['mutations', 'meta'], 'readwrite')
      const mutations = tx.objectStore('mutations')
      const now = new Date().toISOString()
      const id = (n: number) => `01TEST${String(n).padStart(20, '0')}`.slice(0, 26)
      mutations.put({ client_seq: info.seq++, client_id: info.client, entity: 'item', entity_id: id(1), op: 'upsert', payload: { box_id: 'invalid', name: 'Invalid first batch', quantity: 1, unit: 'pcs' }, occurred_at: now })
      for (let n = 0; n < 199; n++) mutations.put({ client_seq: info.seq++, client_id: info.client, entity: 'item', entity_id: id(n + 2), op: 'upsert', payload: { box_id: boxId, name: `Filler ${n}`, quantity: 1, unit: 'pcs' }, occurred_at: now })
      mutations.put({ client_seq: info.seq++, client_id: info.client, entity: 'item', entity_id: id(201), op: 'upsert', payload: { box_id: boxId, name: 'After batch boundary', quantity: 1, unit: 'pcs' }, occurred_at: now })
      tx.objectStore('meta').put({ key: 'nextSeq', value: info.seq })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  }, box)
  await context.setOffline(false)
  await expect(page.getByTestId('sync-error-details')).toContainText('An item needs a valid box_id.', { timeout: 30_000 })
  await expect.poll(() => count(page, 'mutations')).toBe(1)
  const second = await browser.newContext({ storageState: 'e2e/.storage.json' })
  const page2 = await second.newPage()
  await page2.goto(`/boxes/${box}`)
  await expect(page2.getByTestId('item-row').filter({ hasText: 'After batch boundary' })).toBeVisible()
  await second.close()
})

// C-02 is resolved (ADR 0014): the Go server serves script-src 'self'
// 'wasm-unsafe-eval', so the fake camera really decodes in these tests.
test('fake camera decodes a known code; wasm stays on origin', async ({ page, baseURL }) => {
  const external: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (!url.startsWith(baseURL!) && !url.startsWith('data:') && !url.startsWith('blob:')) external.push(url)
  })
  const box = await createBox(page, 'ScanBox')
  await putCode(page, box)
  await page.goto('/scan')
  await page.getByTestId('scan-start').click()
  await expect(page).toHaveURL(/\/b\/7K3M9QX2AB$/, { timeout: 30_000 })
  await expect(page.getByRole('heading', { name: /ScanBox/ })).toBeVisible()
  expect(external).toEqual([])
  const wasm = await page.evaluate(() => (window as unknown as { __kkScan: { wasmUrl: string } }).__kkScan.wasmUrl)
  expect(wasm.startsWith(baseURL!)).toBe(true)
})

test('fake camera on an unused code opens the create-box sheet', async ({ page }) => {
  await putCode(page, null)
  await page.goto('/scan')
  await page.getByTestId('scan-start').click()
  await expect(page.locator('[data-testid="create-box-sheet"]')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('[data-testid="create-box-sheet"]')).toContainText(CODE)
})

test('fake camera on an unknown code opens the create-box sheet with that code', async ({ page }) => {
  await page.goto('/scan')
  await page.getByTestId('scan-start').click()
  await expect(page).toHaveURL(/\/b\/7K3M9QX2AB$/, { timeout: 30_000 })
  await expect(page.getByTestId('create-box-sheet')).toContainText(CODE)
  await expect(page.getByTestId('own-code')).toHaveValue(CODE)
})

test('offline fake-camera scan of a known code works', async ({ page, context }) => {
  const box = await createBox(page, 'CellarBox')
  await putCode(page, box)
  await page.goto('/boxes')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await context.setOffline(true)
  await page.goto('/scan')
  await page.getByTestId('scan-start').click()
  await expect(page.locator('header')).toBeVisible()
  await expect(page).toHaveURL(/\/b\/7K3M9QX2AB$/, { timeout: 30_000 })
  await expect(page.getByRole('heading', { name: /CellarBox/ })).toBeVisible()
})

test('switching user wipes the replica then pulls a full snapshot', async ({ page }) => {
  const box = await createBox(page, 'SwitchBox')
  await expect.poll(() => count(page, 'mutations')).toBe(0)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await page.context().setOffline(true)
  await page.goto(`/boxes/${box}`)
  await addItem(page, 'OfflineOnly')
  expect(await count(page, 'mutations')).toBeGreaterThan(0)
  await page.context().setOffline(false)

  await page.route('**/api/me', async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    await route.fulfill({
      response,
      json: { ...json, id: '01AAAAAAAAAAAAAAAAAAAAAAAAB', username: 'other' },
    })
  })
  await page.reload()
  const banner = page.locator('[data-testid="sync-switch"]')
  await expect(banner).toBeVisible()
  await page.getByRole('button', { name: 'Löschen und neu laden' }).click()
  await expect(banner).toBeHidden()
  await expect.poll(() => count(page, 'mutations')).toBe(0)
  await page.goto(`/boxes/${box}`)
  await expect(page.locator('[data-testid="item-row"]').filter({ hasText: 'OfflineOnly' })).toHaveCount(0)
})

test('409 app_version shows a sticky banner and stops retrying', async ({ page }) => {
  let syncCalls = 0
  const reject = async (route: import('@playwright/test').Route) => {
    syncCalls++
    await route.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'app_version', message: 'This client needs app version 1.' }),
    })
  }
  await page.route('**/api/sync/snapshot*', reject)
  await page.route('**/api/sync/pull*', reject)
  await page.reload()
  await expect(page.locator('[data-testid="sync-app-version"]')).toBeVisible()
  const seen = syncCalls
  expect(seen).toBeGreaterThan(0)
  await page.waitForTimeout(2500)
  expect(syncCalls).toBe(seen)
})

test('an expired session opens the login screen and keeps the queue', async ({ page, context }) => {
  const box = await createBox(page, 'AuthBox')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await context.setOffline(true)
  await page.goto(`/boxes/${box}`)
  await addItem(page, 'Keep me')
  expect(await count(page, 'mutations')).toBeGreaterThan(0)
  await context.clearCookies()
  await context.setOffline(false)
  await page.reload()
  await expect(page).toHaveURL(/\/login$/, { timeout: 30_000 })
  expect(await count(page, 'mutations')).toBeGreaterThan(0)
})

test('item form and box form are modal sheets inside the phone viewport', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 })
  await createBox(page, 'Sheetbox')
  await page.getByRole('button', { name: 'Artikel hinzufügen' }).click()
  const sheet = page.locator('[data-testid="item-sheet"]')
  await expect(sheet).toBeVisible()
  expect(await sheet.evaluate((el) => (el as HTMLDialogElement).matches(':modal'))).toBe(true)
  const box = await sheet.boundingBox()
  expect(box!.y).toBeGreaterThanOrEqual(0)
  expect(box!.y + box!.height).toBeLessThanOrEqual(852)
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)

  await page.getByRole('button', { name: 'Box bearbeiten' }).click()
  await expect(page.locator('[data-testid="box-sheet"]')).toBeVisible()
  await page.getByRole('button', { name: 'Abbrechen' }).click()
  await expect(page.locator('[data-testid="box-sheet"]')).toHaveCount(0)
})

test('sections are created, renamed, reordered and archived offline, then synced', async ({ page, context, browser }) => {
  await page.goto('/more/settings')
  await expect(page.getByTestId('section-row').first()).toBeVisible()
  await expect.poll(() => count(page, 'mutations')).toBe(0)
  await context.setOffline(true)

  await page.getByRole('button', { name: 'Kategorie hinzufügen' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Offline Kategorie')
  await page.getByRole('button', { name: 'Speichern' }).last().click()
  const row = page.getByTestId('section-row').filter({ hasText: 'Offline Kategorie' })
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: 'Bearbeiten', exact: true }).click()
  await page.getByLabel('Name', { exact: true }).fill('Umbenannt offline')
  await page.getByRole('button', { name: 'Speichern' }).last().click()
  const renamed = page.getByTestId('section-row').filter({ hasText: 'Umbenannt offline' })
  await expect(renamed).toBeVisible()
  const index = async (p: Page) => (await p.getByTestId('section-row').allTextContents()).findIndex((text) => text.includes('Umbenannt offline'))
  const before = await index(page)
  // KK-UI-08: a row shows two actions; the others are worded buttons behind "more".
  await expect(renamed.getByRole('button')).toHaveCount(2)
  await renamed.getByTestId('section-more').click()
  const menu = page.getByTestId('section-menu')
  await expect(menu.getByRole('heading')).toContainText('Umbenannt offline')
  for (const word of ['Nach oben', 'Nach unten', 'Archivieren', 'Löschen']) await expect(menu.getByRole('button', { name: word, exact: true })).toBeVisible()
  await menu.getByRole('button', { name: 'Nach oben' }).click()
  await expect(menu).toHaveCount(0)
  await expect.poll(() => index(page)).toBe(before - 1)
  await renamed.getByTestId('section-more').click()
  await page.getByTestId('section-menu').getByRole('button', { name: 'Archivieren', exact: true }).click()
  await expect(renamed).toContainText('Archiviert')
  expect(await count(page, 'mutations')).toBeGreaterThan(0)

  await context.setOffline(false)
  await expect.poll(() => count(page, 'mutations'), { timeout: 30_000 }).toBe(0)
  const second: BrowserContext = await browser.newContext({ storageState: 'e2e/.storage.json' })
  const page2 = await second.newPage()
  await page2.goto('/more/settings')
  const synced = page2.getByTestId('section-row').filter({ hasText: 'Umbenannt offline' })
  await expect(synced).toContainText('Archiviert', { timeout: 30_000 })
  expect(await index(page2)).toBe(before - 1)
  await expect(page2.getByTestId('section-row').filter({ hasText: 'Offline Kategorie' })).toHaveCount(0)
  await second.close()
})

test('a box created offline appears on a second device after sync', async ({ page, context, browser }) => {
  await page.goto('/boxes')
  await expect(page.getByRole('button', { name: 'Neue Box' })).toBeVisible()
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await expect.poll(() => count(page, 'mutations')).toBe(0)
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('Offline Kiste')
  await page.getByRole('button', { name: 'Speichern' }).last().click()
  const box = await boxIdFromUrl(page)
  await expect(page.getByRole('heading', { name: /Offline Kiste/ })).toBeVisible()
  expect(await count(page, 'mutations')).toBeGreaterThan(0)
  await context.setOffline(false)
  await expect.poll(() => count(page, 'mutations'), { timeout: 30_000 }).toBe(0)

  const second: BrowserContext = await browser.newContext({ storageState: 'e2e/.storage.json' })
  const page2 = await second.newPage()
  await page2.goto(`/boxes/${box}`)
  await expect(page2.getByRole('heading', { name: /Offline Kiste/ })).toBeVisible({ timeout: 30_000 })
  await second.close()
})

test('camera denied: the code can be typed and opens the box', async ({ browser }) => {
  const denied = await browser.newContext({ storageState: 'e2e/.storage.json', permissions: [] })
  await denied.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'))
  })
  const page = await denied.newPage()
  const box = await createBox(page, 'Tippbox')
  await putCode(page, box)
  await page.goto('/scan')
  await page.getByTestId('scan-start').click()
  const manual = page.getByLabel('Code eingeben')
  await expect(manual).toBeVisible()
  await manual.fill(CODE.toLowerCase())
  await manual.press('Enter')
  await expect(page).toHaveURL(new RegExp(`/b/${CODE}$`))
  await expect(page.getByRole('heading', { name: /Tippbox/ })).toBeVisible()
  await denied.close()
})
