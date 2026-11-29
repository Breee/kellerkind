import { expect, test, type Page } from '@playwright/test'

const BARCODE = '4006040197218'
const PRODUCT = '<img src=x onerror=alert(1)> Hafermilch'

async function createBox(page: Page, name: string) {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill(name)
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  await expect(page.locator('[data-testid="photo-field"]').first()).toBeVisible()
}

async function openItemForm(page: Page) {
  await page.getByRole('button', { name: 'Artikel hinzufügen' }).click()
  await expect(page.locator('[data-testid="barcode-input"]')).toBeVisible()
}

async function mockLookup(page: Page, status: number, body: unknown) {
  await page.route(`**/api/lookup/barcode/${BARCODE}`, (route) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }))
}

test('online lookup fills an empty name and renders OFF text as text', async ({ page }) => {
  await createBox(page, 'BarcodeBox')
  await openItemForm(page)
  await mockLookup(page, 200, { barcode: BARCODE, product_name: PRODUCT, brand: 'B', quantity: '1 l' })
  await page.locator('[data-testid="barcode-input"]').fill(BARCODE)
  await page.locator('[data-testid="barcode-lookup"]').click()

  await expect(page.locator('[data-testid="barcode-hint"]')).toContainText('Gefunden')
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue(PRODUCT)
  await expect(page.locator('img[src="x"]')).toHaveCount(0) // never rendered as HTML
})

test('a user-edited name is never overwritten without confirm', async ({ page }) => {
  await createBox(page, 'BarcodeConfirm')
  await openItemForm(page)
  await mockLookup(page, 200, { barcode: BARCODE, product_name: 'Hafermilch', brand: '', quantity: '' })
  await page.getByLabel('Name', { exact: true }).fill('Mein Name')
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
