import { expect, test, type Page } from '@playwright/test'
import { addItem, openAdd, openEdit } from './helpers'

const BARCODE = '4006040197218'

async function createBox(page: Page, name: string) {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill(name)
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  await page.route(`**/api/lookup/barcode/${BARCODE}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ barcode: BARCODE, product_name: 'Hafermilch', brand: 'B', quantity: '1 l' }),
    }))
}

test('fake camera decodes an EAN-13 into the edit form', async ({ page }) => {
  await createBox(page, 'EANBox')
  await addItem(page, 'Karton')
  const sheet = await openEdit(page, 'Karton')
  await sheet.getByLabel('Name', { exact: true }).fill('')
  await page.locator('[data-testid="barcode-scan-toggle"]').click()
  await expect(page.locator('[data-testid="barcode-scanner"]')).toBeVisible()

  await expect(page.locator('[data-testid="barcode-input"]')).toHaveValue(BARCODE, { timeout: 30_000 })
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Hafermilch')
  expect(await page.evaluate(() => (window as unknown as { __kkScan: { mode: string } }).__kkScan.mode)).toBe('barcode')
  await expect(page.locator('[data-testid="barcode-scanner"]')).toHaveCount(0) // sheet closes after decode
})

test('the add sheet scans a tin into a card, counts it once and saves one item', async ({ page }) => {
  await createBox(page, 'ScanFill')
  const sheet = await openAdd(page, { manual: false })
  await expect(sheet.getByTestId('item-scanner')).toBeVisible()
  await expect(sheet.getByTestId('draft-barcode')).toHaveText(BARCODE, { timeout: 30_000 })
  await expect(sheet.getByLabel('Name', { exact: true })).toHaveValue('Hafermilch')
  // A tin that stays in view is counted once.
  await page.waitForTimeout(4000)
  await expect(sheet.getByTestId('draft-quantity')).toHaveValue('1')
  await sheet.getByTestId('draft-plus').click()
  await sheet.getByTestId('date-1y').click()
  await page.getByTestId('add-done').click()
  await expect(page.getByTestId('item-row')).toHaveCount(1)
  await expect(page.getByTestId('item-row')).toContainText('Hafermilch')
  await expect(page.getByTestId('item-row')).toContainText('2')
})
