import { expect, test, type Page } from './test'
import { closeAdd, openAdd, openEdit } from './helpers'

const BARCODE = '4006040197218'
const DUPLICATE = '4005708906223'
const UNKNOWN = '8719992755721'
const EMPTY = '8719992755400'
const OTHER = '4006040197225'

async function createBox(page: Page, name: string) {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill(name)
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  await page.route('**/api/lookup/barcode/*', (route) => route.fulfill({
    status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'upstream_unavailable' }),
  }))
}

async function addBarcodeItem(page: Page, name: string, barcode: string, expiry?: string, empty = false) {
  const sheet = await openAdd(page)
  await sheet.getByLabel('Name', { exact: true }).fill(name)
  await sheet.getByTestId('draft-plus').click()
  if (empty) {
    await sheet.getByTestId('draft-minus').click()
    await sheet.getByTestId('draft-minus').click()
  }
  if (expiry) await sheet.getByTestId('draft-expiry').fill(expiry)
  await sheet.getByTestId('draft-more').click()
  await sheet.getByTestId('barcode-input').fill(barcode)
  await closeAdd(page)
  await expect(page.getByTestId('item-row').filter({ hasText: name || barcode }).first()).toBeVisible()
}

async function openTake(page: Page, barcode = BARCODE, manual = true) {
  await page.getByTestId('take-items').click()
  const sheet = page.getByTestId('shopping-sheet')
  await expect(sheet).toBeVisible()
  if (manual) {
    await sheet.getByRole('button', { name: 'Code eingeben', exact: true }).click()
    await sheet.getByLabel('Code eingeben', { exact: true }).fill(barcode)
    await sheet.getByRole('button', { name: 'Öffnen', exact: true }).click()
  }
  await expect(sheet.getByTestId('shopping-review')).toBeVisible({ timeout: 30_000 })
  return sheet
}

async function row(page: Page, name: string) {
  return page.getByTestId('item-row').filter({ hasText: name }).first()
}

test('guided review identifies the product and only Yes takes one', async ({ page }) => {
  await createBox(page, 'ShoppingGuided')
  await addBarcodeItem(page, 'Haferdrink', BARCODE)
  await page.route(`**/api/lookup/barcode/${BARCODE}`, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ barcode: BARCODE, product_name: 'Hafermilch', brand: 'B', quantity: '1 l' }),
  }))
  const sheet = await openTake(page)
  await expect(sheet.getByTestId('shopping-name')).toHaveText('Haferdrink')
  await expect(sheet.getByTestId('household-name')).toHaveText('Haferdrink')
  await expect(sheet.getByTestId('database-name')).toHaveText('Hafermilch')
  await expect(sheet.getByTestId('database-link')).toHaveAttribute('href', `https://world.openfoodfacts.org/product/${BARCODE}`)
  await expect(sheet.getByTestId('household-occurrences')).toContainText('2 Stück')
  await expect(sheet.getByTestId('camera')).toHaveCount(0)
  await sheet.getByTestId('take-no').click()
  await expect((await row(page, 'Haferdrink')).getByTestId('item-quantity')).toHaveValue('2')
  await expect(sheet.getByTestId('take-next')).toBeVisible()
  await sheet.getByTestId('take-another-no').click()
  await openTake(page)
  await page.getByTestId('take-yes').click()
  await expect(page.getByTestId('take-result')).toContainText('Noch 1 vorhanden')
  await expect((await row(page, 'Haferdrink')).getByTestId('item-quantity')).toHaveValue('1')
  await page.getByTestId('take-undo').click()
  await expect(page.getByTestId('take-result')).toHaveCount(0)
  await expect((await row(page, 'Haferdrink')).getByTestId('item-quantity')).toHaveValue('2')
  await page.reload()
  await expect(page.getByTestId('take-undo')).toHaveCount(0)
  await expect((await row(page, 'Haferdrink')).getByTestId('item-quantity')).toHaveValue('2')
})

test('add review keeps a typed household name and shows household quantities', async ({ page }) => {
  await createBox(page, 'ShoppingAdd')
  await addBarcodeItem(page, 'Vorrat Milch', BARCODE)
  await expect((await row(page, 'Vorrat Milch')).getByTestId('item-quantity')).toHaveValue('2')
  await page.waitForFunction(() => new Promise((resolve) => {
    const request = indexedDB.open('kellerkind-replica')
    request.onsuccess = () => {
      const all = request.result.transaction('items', 'readonly').objectStore('items').getAll()
      all.onsuccess = () => resolve((all.result as { name: string }[]).some((item) => item.name === 'Vorrat Milch'))
    }
  }))
  await page.route(`**/api/lookup/barcode/${BARCODE}`, (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ barcode: BARCODE, product_name: 'Hafermilch', brand: 'B', quantity: '1 l' }),
  }))
  const sheet = await openAdd(page, { manual: false })
  await sheet.getByTestId('add-mode-scan').click()
  await expect(sheet.getByTestId('review-barcode')).toHaveText(BARCODE, { timeout: 30_000 })
  const review = sheet.getByTestId('scan-review')
  await expect(review).toBeVisible({ timeout: 30_000 })
  await expect(review.getByTestId('review-name')).toHaveValue('Vorrat Milch')
  await expect(review.getByTestId('database-name')).toHaveText('Hafermilch')
  await expect(review.getByTestId('household-occurrences')).toContainText('2 Stück')
  await review.getByTestId('review-name').fill('Eigener Name')
  await expect(review.getByTestId('review-name')).toHaveValue('Eigener Name')
  await review.getByTestId('review-expiry').fill('2029-01-01')
  await review.getByTestId('review-add').click()
  await review.getByTestId('another-no').click()
  await expect((await row(page, 'Eigener Name')).getByTestId('item-quantity')).toHaveValue('1')
})

test('duplicate expiry rows and another-box occurrences never change the wrong item', async ({ page }) => {
  await createBox(page, 'OtherShopping')
  await addBarcodeItem(page, 'Milch andere Box', DUPLICATE)
  await createBox(page, 'DuplicateShopping')
  await addBarcodeItem(page, 'Haferdrink alt', DUPLICATE, '2027-01-01')
  await addBarcodeItem(page, 'Haferdrink neu', DUPLICATE, '2028-01-01')
  const sheet = await openTake(page, DUPLICATE)
  await expect(sheet.getByTestId('household-occurrences')).toContainText('OtherShopping')
  await expect(sheet.getByTestId('shopping-choice')).toHaveCount(2)
  await expect(sheet.getByTestId('take-yes')).toHaveCount(0)
  await sheet.getByTestId('shopping-choice').filter({ hasText: '2028-01-01' }).click()
  await sheet.getByTestId('take-yes').click()
  await expect(sheet.getByTestId('take-result')).toContainText('Noch 1 vorhanden')
  await expect((await row(page, 'Haferdrink alt')).getByTestId('item-quantity')).toHaveValue('2')
  await expect((await row(page, 'Haferdrink neu')).getByTestId('item-quantity')).toHaveValue('1')
  await sheet.getByTestId('take-another-no').click()
  await page.goto('/search')
  await page.getByTestId('search-input').fill('Haferdrink')
  await expect(page.getByTestId('search-result').filter({ hasText: 'Haferdrink' }).first()).toBeVisible()
})

test('offline review shows an unavailable database, zero rows, and no-match without changes', async ({ page, context }) => {
  await createBox(page, 'EmptyShopping')
  await addBarcodeItem(page, 'Leere Milch', EMPTY, undefined, true)
  await context.setOffline(true)
  const zero = await openTake(page, EMPTY)
  await expect(zero.getByTestId('database-state')).toContainText('nicht erreichbar')
  await expect(zero.getByTestId('shopping-empty')).toBeVisible()
  await expect(zero.getByTestId('take-yes')).toBeDisabled()
  await expect((await row(page, 'Leere Milch')).getByTestId('item-quantity')).toHaveValue('0')
  await zero.getByTestId('take-no').click()
  await zero.getByTestId('take-another-no').click()
  const missing = await openTake(page, OTHER)
  await expect(missing.getByTestId('shopping-not-here')).toBeVisible()
  await expect(missing.getByTestId('take-yes')).toHaveCount(0)
  await expect(missing.getByTestId('shopping-search')).toHaveAttribute('href', `/search?q=${encodeURIComponent(JSON.stringify(OTHER))}`)
  await missing.getByTestId('shopping-retry-code').click()
  await expect(page.getByLabel('Code eingeben', { exact: true })).toHaveValue(OTHER)
  await page.getByLabel('Code eingeben', { exact: true }).fill(EMPTY)
  await page.getByRole('button', { name: 'Öffnen', exact: true }).click()
  await expect(page.getByTestId('shopping-empty')).toBeVisible()
  await context.setOffline(false)
  await page.reload()
  await openTake(page, OTHER)
  await page.getByTestId('shopping-search').click()
  await expect(page.getByTestId('search-input')).toHaveValue(OTHER)
  await context.setOffline(false)
})

test('offline take survives reload/reconnect', async ({ page, context }) => {
  await createBox(page, 'ShoppingOffline')
  await addBarcodeItem(page, UNKNOWN, UNKNOWN)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await context.setOffline(true)
  await page.reload()
  const unknown = await openTake(page, UNKNOWN)
  await expect(unknown.getByTestId('shopping-name-input')).toBeVisible()
  await unknown.getByTestId('shopping-name-input').fill('Hafer eigen')
  await unknown.getByTestId('shopping-name-save').click()
  await expect(unknown.getByTestId('shopping-name')).toHaveText('Hafer eigen')
  await unknown.getByTestId('take-yes').click()
  await expect(unknown.getByTestId('take-result')).toContainText('Noch 1 vorhanden')
  await unknown.getByTestId('take-another-no').click()
  await page.reload()
  await expect((await row(page, 'Hafer eigen')).getByTestId('item-quantity')).toHaveValue('1')
  const undoSheet = await openTake(page, UNKNOWN)
  await expect(undoSheet.getByTestId('shopping-name')).toHaveText('Hafer eigen')
  await undoSheet.getByTestId('take-yes').click()
  await expect(undoSheet.getByTestId('take-result')).toContainText('Noch 0 vorhanden')
  await undoSheet.getByTestId('take-undo').click()
  await expect(undoSheet.getByTestId('take-result')).toHaveCount(0)
  await undoSheet.getByTestId('take-another-no').click()
  await page.reload()
  await expect((await row(page, 'Hafer eigen')).getByTestId('item-quantity')).toHaveValue('1')
  const afterUndo = await openTake(page, UNKNOWN)
  await expect(afterUndo.getByTestId('shopping-name')).toHaveText('Hafer eigen')
  // A later offline edit through the real item controls must not be overwritten.
  await afterUndo.getByTestId('shopping-back-to-box').click()
  const quantity = (await row(page, 'Hafer eigen')).getByTestId('item-quantity')
  await quantity.fill('5')
  await quantity.press('Tab')
  await expect(quantity).toHaveValue('5')
  const changed = await openTake(page, UNKNOWN)
  await changed.getByTestId('take-yes').click()
  await expect(changed.getByTestId('take-result')).toContainText('Noch 4 vorhanden')
  await expect((await row(page, 'Hafer eigen')).getByTestId('item-quantity')).toHaveValue('4')
  await changed.getByTestId('take-another-no').click()
  await context.setOffline(false)
  await expect(page.getByTestId('pending-bubble')).toHaveCount(0, { timeout: 20_000 })
})

test('repeated scans require explicit confirmation and take exactly one each', async ({ page }) => {
  await createBox(page, 'ShoppingRepeated')
  await addBarcodeItem(page, 'Haferdrink', BARCODE)
  for (const remaining of [1, 0]) {
    const sheet = await openTake(page)
    await sheet.getByTestId('take-yes').click()
    await expect(sheet.getByTestId('take-result')).toContainText(`Noch ${remaining} vorhanden`)
    await expect((await row(page, 'Haferdrink')).getByTestId('item-quantity')).toHaveValue(`${remaining}`)
    await sheet.getByTestId('take-another-no').click()
  }
  const empty = await openTake(page)
  await expect(empty.getByTestId('shopping-empty')).toBeVisible()
  await expect(empty.getByTestId('take-yes')).toBeDisabled()
})

test('camera stays in review once and applies only one confirmation', async ({ page }) => {
  await createBox(page, 'ShoppingCamera')
  await addBarcodeItem(page, 'Haferdrink', BARCODE)
  const sheet = await openTake(page, BARCODE, false)
  await expect(sheet.getByTestId('review-barcode')).toHaveCount(0)
  await page.waitForTimeout(4000)
  await expect(page.getByTestId('shopping-review')).toHaveCount(1)
  await expect(sheet.getByTestId('shopping-name')).toHaveText('Haferdrink')
  await expect(sheet.getByTestId('take-yes')).toHaveCount(1)
  await sheet.getByTestId('take-yes').dblclick()
  await expect(sheet.getByTestId('take-result')).toContainText('Noch 1 vorhanden')
  await expect((await row(page, 'Haferdrink')).getByTestId('item-quantity')).toHaveValue('1')
})

test('denied camera keeps manual shopping available', async ({ page }) => {
  await createBox(page, 'ShoppingDenied')
  await addBarcodeItem(page, 'Haferdrink', BARCODE)
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'))
  })
  await page.reload()
  await page.getByTestId('take-items').click()
  const sheet = page.getByTestId('shopping-sheet')
  await expect(sheet.getByLabel('Code eingeben', { exact: true })).toBeVisible({ timeout: 30_000 })
  await sheet.getByLabel('Code eingeben', { exact: true }).fill(BARCODE)
  await sheet.getByRole('button', { name: 'Öffnen', exact: true }).click()
  await expect(sheet.getByTestId('shopping-name')).toHaveText('Haferdrink')
})

test('a scan resolves a unique row even when items load after the barcode', async ({ page }) => {
  await createBox(page, 'ShoppingHydration')
  await addBarcodeItem(page, 'Haferdrink', BARCODE)
  await expect.poll(() => page.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open('kellerkind-replica')
    open.onsuccess = () => {
      const db = open.result
    const all = db.transaction('mutations', 'readonly').objectStore('mutations').count()
      all.onsuccess = () => { resolve(all.result); open.result.close() }
    }
  }))).toBe(0)
  await page.route('**/api/sync/pull**', async (route) => {
    await new Promise((done) => setTimeout(done, 2000))
    await route.continue()
  })
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('kellerkind-replica')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction(['items', 'serverRows', 'meta'], 'readwrite')
      tx.objectStore('items').clear()
      tx.objectStore('serverRows').clear()
      tx.objectStore('meta').put({ key: 'cursor', value: 0 })
      tx.oncomplete = () => { db.close(); resolve() }
      tx.onerror = () => reject(tx.error)
    }
  }))
  await page.reload()
  const sheet = await openTake(page)
  // Before pull lands: no stored rows → no match yet.
  await expect(sheet.getByTestId('shopping-not-here')).toBeVisible()
  // After the delayed pull completes, useEffect sees the unique match and auto-selects.
  await expect(sheet.getByTestId('shopping-not-here')).toBeHidden({ timeout: 10_000 })
  await expect(sheet.getByTestId('take-yes')).toBeVisible()
  await expect(sheet.getByTestId('shopping-name')).toHaveText('Haferdrink')
})

test('a stale confirmation and stale Undo never overwrite later edits', async ({ page, context }) => {
  await createBox(page, 'ShoppingStale')
  await addBarcodeItem(page, 'Haferdrink', BARCODE)
  const other = await context.newPage()
  await other.goto(page.url())
  const otherQuantity = (await row(other, 'Haferdrink')).getByTestId('item-quantity')
  await expect(otherQuantity).toHaveValue('2')
  const sheet = await openTake(page)
  const boxId = page.url().split('/').pop()!
  const quantity = () => page.evaluate((id) => new Promise((resolve) => {
    const request = indexedDB.open('kellerkind-replica')
    request.onsuccess = () => {
      const all = request.result.transaction('items', 'readonly').objectStore('items').getAll()
      all.onsuccess = () => resolve((all.result as { name: string; quantity: number; box_id: string }[])
        .find((item) => item.name === 'Haferdrink' && item.box_id === id)?.quantity)
    }
  }), boxId)
  await otherQuantity.fill('5')
  await otherQuantity.press('Tab')
  await expect.poll(quantity).toBe(5)
  await sheet.getByTestId('take-yes').click()
  await expect(sheet.getByText('Der Artikel wurde zwischenzeitlich geändert. Bitte erneut prüfen.')).toBeVisible()
  await expect(otherQuantity).toHaveValue('5')
  await sheet.getByTestId('take-another-no').click()
  await page.reload()
  await expect((await row(page, 'Haferdrink')).getByTestId('item-quantity')).toHaveValue('5')
  const taken = await openTake(page)
  await taken.getByTestId('take-yes').click()
  await expect(taken.getByTestId('take-result')).toContainText('Noch 4 vorhanden')
  await otherQuantity.fill('7')
  await otherQuantity.press('Tab')
  await expect.poll(quantity).toBe(7)
  await taken.getByTestId('take-undo').click()
  await expect(taken.getByText('Rückgängig würde eine neuere Änderung überschreiben. Der Artikel wurde nicht verändert.')).toBeVisible()
  await expect(otherQuantity).toHaveValue('7')
  await taken.getByRole('button', { name: 'Schließen', exact: true }).click()
  await expect(taken).toHaveCount(0)
  const next = await openTake(page)
  await next.getByTestId('take-yes').click()
  await expect(next.getByTestId('take-result')).toContainText('Noch 6 vorhanden')
  const edit = await openEdit(other, 'Haferdrink')
  await edit.getByLabel('Notizen').fill('Changed after the take')
  await edit.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(edit).toHaveCount(0)
  await next.getByTestId('take-undo').click()
  await expect(next.getByText('Rückgängig würde eine neuere Änderung überschreiben. Der Artikel wurde nicht verändert.')).toBeVisible()
  await expect(otherQuantity).toHaveValue('6')
  await expect.poll(quantity).toBe(6)
  await other.close()
})

test('sync failure keeps the local take queued and durable until recovery', async ({ page }) => {
  await createBox(page, 'ShoppingSyncFailure')
  await addBarcodeItem(page, 'Haferdrink', BARCODE)
  await page.route('**/api/sync/push', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }))
  const sheet = await openTake(page)
  await sheet.getByTestId('take-yes').click()
  await expect(sheet.getByTestId('take-result')).toContainText('Noch 1 vorhanden')
  await expect(page.getByTestId('sync-error-indicator')).toBeVisible({ timeout: 20_000 })
  await sheet.getByTestId('take-another-no').click()
  await page.reload()
  await expect((await row(page, 'Haferdrink')).getByTestId('item-quantity')).toHaveValue('1')
  await page.unroute('**/api/sync/push')
  await expect(page.getByTestId('pending-bubble')).toHaveCount(0, { timeout: 20_000 })
})

test('the Barcodes table groups codes, overrides placeholder names offline and keeps user names', async ({ page, context }) => {
  const code = '4000000000017'
  await createBox(page, 'BarcodeList')
  await addBarcodeItem(page, code, code, '2031-01-01')
  await addBarcodeItem(page, code, code, '2032-01-01')
  await addBarcodeItem(page, 'Eigener Name', code, '2033-01-01')
  await page.goto('/more')
  await page.getByRole('main').locator('a[href="/barcodes"]').click()
  await expect(page).toHaveURL(/\/barcodes$/)
  const row = page.getByTestId('barcode-row').filter({ hasText: code })
  await expect(row).toHaveCount(1)
  await expect(row.getByTestId('barcode-occurrences')).toContainText('3')
  await expect(row.getByTestId('barcode-boxes')).toContainText('BarcodeList')
  await expect(row.getByTestId('barcode-sync')).toBeVisible()
  await context.setOffline(true)
  await row.getByTestId('barcode-name').fill('Mineralwasser')
  await row.getByTestId('barcode-name').press('Enter')
  await expect(row.getByTestId('barcode-name')).toHaveValue(/Mineralwasser|Eigener Name/)
  await context.setOffline(false)
  await page.reload()
  await page.goto('/search')
  await page.getByRole('searchbox').or(page.getByRole('textbox')).first().fill(code)
  await expect(page.getByText('Eigener Name').first()).toBeVisible()
  await page.goto('/barcodes')
  await expect(page.getByTestId('barcode-row').filter({ hasText: code }).getByTestId('barcode-name')).toHaveValue('Mineralwasser')
  await page.getByTestId('filter-needs').click()
  await expect(page.getByTestId('barcode-row').filter({ hasText: code })).toHaveCount(0)
})

test('the Barcodes sync button fetches the external name and shows it', async ({ page }) => {
  const code = '4000000000024'
  await createBox(page, 'SyncBox')
  await addBarcodeItem(page, 'Eigener Saft', code)
  let calls = 0
  await page.route(`**/api/lookup/barcode/${code}`, (route) => {
    calls++
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ barcode: code, product_name: 'Apfelsaft Extern', brand: 'B', quantity: '1 l' }) })
  })
  await page.goto('/barcodes')
  const row = page.getByTestId('barcode-row').filter({ hasText: code })
  await row.getByTestId('barcode-sync').click()
  await expect(row).toContainText('Apfelsaft Extern')
  await expect(row.getByTestId('barcode-external')).toHaveText(/./)
  expect(calls).toBeGreaterThan(0)
  await expect(row.getByTestId('barcode-name')).toHaveValue('Eigener Saft')
})

test('Scannen has Boxes and Barcodes tabs; the Barcodes tab looks up a product', async ({ page }) => {
  await page.route('**/api/lookup/barcode/4000000000031', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ barcode: '4000000000031', product_name: 'Tab Produkt', brand: 'B', quantity: '1' }) }))
  await page.goto('/scan')
  await expect(page.getByTestId('scan-tab-boxes')).toHaveAttribute('data-state', 'active')
  await page.getByTestId('scan-tab-barcodes').click()
  await expect(page).toHaveURL(/tab=barcodes/)
  const panel = page.getByRole('tabpanel')
  await panel.getByRole('button', { name: 'Code eingeben', exact: true }).click()
  await panel.getByLabel('Code eingeben', { exact: true }).fill('4000000000031')
  await panel.getByRole('button', { name: 'Öffnen', exact: true }).click()
  await expect(page.getByTestId('database-name')).toHaveText('Tab Produkt')
  await page.getByTestId('scan-barcode-again').click()
  await expect(page.getByTestId('scan-barcode-result')).toHaveCount(0)
})

test('a scanned barcode can be named right away on the Barcodes tab', async ({ page }) => {
  const code = '4000000000055'
  await createBox(page, 'ScanNameBox')
  await addBarcodeItem(page, 'Platzhalter', code)
  await page.goto('/scan?tab=barcodes')
  const panel = page.getByRole('tabpanel')
  await panel.getByRole('button', { name: 'Code eingeben', exact: true }).click()
  await panel.getByLabel('Code eingeben', { exact: true }).fill(code)
  await panel.getByRole('button', { name: 'Öffnen', exact: true }).click()
  await expect(page.getByTestId('scan-barcode-result')).toBeVisible()
  await page.getByTestId('scan-name').fill('Schnell Name')
  await page.getByTestId('scan-name-save').click()
  await expect(page.getByTestId('scan-name-save')).toHaveText('Name gespeichert')
  await page.goto('/barcodes')
  await expect(page.getByTestId('barcode-row').filter({ hasText: code }).getByTestId('barcode-name')).toHaveValue('Schnell Name')
})
