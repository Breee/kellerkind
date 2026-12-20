import { expect, test, type Page } from './test'
import { addItem, openEdit } from './helpers'

const BARCODE = '4006040197218'
const PRODUCT = '<img src=x onerror=alert(1)> Hafermilch'

async function createBox(page: Page, name: string) {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill(name)
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
}

// The lookup controls live in the edit sheet; adding uses the scanner or the name.
async function openItemForm(page: Page, name = 'Karton') {
  await addItem(page, name)
  await openEdit(page, name)
}

async function mockLookup(page: Page, status: number, body: unknown) {
  await page.route(`**/api/lookup/barcode/${BARCODE}`, (route) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }))
}

test('online lookup fills an empty name and renders OFF text as text', async ({ page }) => {
  await createBox(page, 'BarcodeBox')
  await openItemForm(page)
  await mockLookup(page, 200, { barcode: BARCODE, product_name: PRODUCT, brand: 'B', quantity: '1 l' })
  await page.getByLabel('Name', { exact: true }).fill('')
  await page.locator('[data-testid="barcode-input"]').fill(BARCODE)
  await page.locator('[data-testid="barcode-lookup"]').click()

  await expect(page.locator('[data-testid="barcode-hint"]')).toContainText('Gefunden')
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(PRODUCT)
  await expect(page.locator('img[src="x"]')).toHaveCount(0) // never rendered as HTML
})

test('a user-edited name is never overwritten without confirm', async ({ page }) => {
  await createBox(page, 'BarcodeConfirm')
  await openItemForm(page, 'Mein Name')
  await mockLookup(page, 200, { barcode: BARCODE, product_name: 'Hafermilch', brand: '', quantity: '' })
  await page.locator('[data-testid="barcode-input"]').fill(BARCODE)
  await page.locator('[data-testid="barcode-lookup"]').click()

  const confirm = page.locator('[data-testid="barcode-confirm"]')
  await expect(confirm).toBeVisible()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Mein Name')
  await confirm.getByRole('button', { name: 'Mein Name bleibt' }).click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Mein Name')

  await page.locator('[data-testid="barcode-lookup"]').click()
  await page.locator('[data-testid="barcode-confirm"]').getByRole('button', { name: 'Übernehmen' }).click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Hafermilch')
})

test('an unresolved item exposes not-found and retries without an overwrite confirmation', async ({ page }) => {
  await createBox(page, 'BarcodeRecovery')
  await addItem(page, '', async (sheet) => {
    await sheet.getByRole('button', { name: 'Mehr', exact: true }).click()
    await sheet.getByTestId('barcode-input').fill(BARCODE)
  })
  await mockLookup(page, 404, { error: 'not_found', message: 'No product is known for this barcode.' })
  const row = page.getByTestId('item-row').filter({ hasText: BARCODE })
  await expect(row).toContainText('Nicht gefunden')
  await expect(row).not.toContainText('Name folgt')
  const sheet = await openEdit(page, BARCODE)
  await expect(sheet.getByLabel('Name', { exact: true })).toHaveValue(BARCODE)
  await mockLookup(page, 200, { barcode: BARCODE, product_name: 'Hafermilch', brand: '', quantity: '' })
  await sheet.getByTestId('barcode-lookup').click()
  await expect(sheet.getByLabel('Name', { exact: true })).toHaveValue('Hafermilch')
  await expect(sheet.getByTestId('barcode-confirm')).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(page.getByTestId('item-row').filter({ hasText: 'Hafermilch' })).toBeVisible()
})

test('a delayed lookup cannot overwrite a subsequently typed name', async ({ page }) => {
  await createBox(page, 'BarcodeRace')
  await openItemForm(page, 'Anfangsname')
  await page.getByLabel('Name', { exact: true }).fill('')
  let lookupFinished = false
  await page.route(`**/api/lookup/barcode/${BARCODE}`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500))
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ barcode: BARCODE, product_name: 'Late result', brand: '', quantity: '' }) })
    lookupFinished = true
  })
  await page.getByTestId('barcode-input').fill(BARCODE)
  await page.getByTestId('barcode-lookup').click()
  await page.getByLabel('Name', { exact: true }).fill('Mein neuer Name')
  await expect.poll(() => lookupFinished).toBe(true)
  await expect(page.getByTestId('barcode-confirm')).toHaveCount(0)
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Mein neuer Name')
  await page.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(page.getByTestId('item-row').filter({ hasText: 'Mein neuer Name' })).toBeVisible()
})

test('unavailable lookup can be retried and a manual name can be saved', async ({ page }) => {
  await createBox(page, 'BarcodeUnavailable')
  await openItemForm(page)
  await mockLookup(page, 503, { error: 'upstream_unavailable', message: 'Unavailable' })
  await page.getByTestId('barcode-input').fill(BARCODE)
  await page.getByTestId('barcode-lookup').click()
  await expect(page.getByTestId('barcode-hint')).toContainText('nicht erreichbar')
  await mockLookup(page, 200, { barcode: BARCODE, product_name: 'Hafermilch', brand: '', quantity: '' })
  await page.getByTestId('barcode-lookup').click()
  await page.getByTestId('barcode-confirm').getByRole('button', { name: 'Übernehmen' }).click()
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Hafermilch')
  await page.getByLabel('Name', { exact: true }).fill('Eigener Name')
  await page.getByRole('button', { name: 'Speichern', exact: true }).click()
  await expect(page.getByTestId('item-row').filter({ hasText: 'Eigener Name' })).toBeVisible()
  expect(await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('kellerkind-replica')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const rows = await new Promise<{ product_name: string | null }[]>((resolve, reject) => {
      const request = db.transaction('items').objectStore('items').getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    return rows.some((row) => row.product_name === 'Hafermilch')
  })).toBe(true)
})

test('lookup quota explains the delay without discarding the barcode', async ({ page }) => {
  await createBox(page, 'BarcodeLimit')
  await openItemForm(page)
  await page.route(`**/api/lookup/barcode/${BARCODE}`, (route) => route.fulfill({
    status: 503, headers: { 'Retry-After': '60' }, contentType: 'application/json',
    body: JSON.stringify({ error: 'rate_limited', message: 'Product lookup is limited to 10 new products per minute.' }),
  }))
  await page.locator('[data-testid="barcode-input"]').fill(BARCODE)
  await page.locator('[data-testid="barcode-lookup"]').click()
  await expect(page.locator('[data-testid="barcode-hint"]')).toContainText('10 neue Produkte')
  await expect(page.locator('[data-testid="barcode-input"]')).toHaveValue(BARCODE)
})

test('404 and offline give clear hints and keep the typed barcode', async ({ page, context }) => {
  await createBox(page, 'BarcodeFehler')
  await openItemForm(page)
  await mockLookup(page, 404, { error: 'not_found', message: 'No product is known for this barcode.' })
  await page.locator('[data-testid="barcode-input"]').fill(BARCODE)
  await page.locator('[data-testid="barcode-lookup"]').click()
  await expect(page.locator('[data-testid="barcode-hint"]')).toContainText('Nicht gefunden')

  await context.setOffline(true)
  await page.locator('[data-testid="barcode-lookup"]').click()
  await expect(page.locator('[data-testid="barcode-hint"]')).toContainText('Ohne Netz')
  await expect(page.locator('[data-testid="barcode-input"]')).toHaveValue(BARCODE)
})
