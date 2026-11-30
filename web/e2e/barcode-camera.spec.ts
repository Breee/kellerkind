import { expect, test } from '@playwright/test'

const BARCODE = '4006040197218'

test('fake camera decodes an EAN-13 into the item form without a network lookup', async ({ page }) => {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('EANBox')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)

  await page.getByRole('button', { name: 'Artikel hinzufügen' }).click()
  await page.route(`**/api/lookup/barcode/${BARCODE}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ barcode: BARCODE, product_name: 'Hafermilch', brand: 'B', quantity: '1 l' }),
    }))
  await page.locator('[data-testid="barcode-scan-toggle"]').click()
  await expect(page.locator('[data-testid="barcode-scanner"]')).toBeVisible()

  await expect(page.locator('[data-testid="barcode-input"]')).toHaveValue(BARCODE, { timeout: 30_000 })
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Hafermilch')
  expect(await page.evaluate(() => (window as unknown as { __kkScan: { mode: string } }).__kkScan.mode)).toBe('barcode')
  await expect(page.locator('[data-testid="barcode-scanner"]')).toHaveCount(0) // sheet closes after decode
})

test('scan mode adds an item per barcode and names it', async ({ page }) => {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('ScanMode')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  await page.route(`**/api/lookup/barcode/${BARCODE}`, (route) =>
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ barcode: BARCODE, product_name: 'Hafermilch', brand: 'B', quantity: '1 l' }),
    }))
  await page.getByTestId('scan-mode-open').click()
  await expect(page.getByTestId('scan-log')).toContainText('Hafermilch', { timeout: 30_000 })
  // The camera keeps seeing the same tin: it counts again only after 3 s.
  await expect(page.getByTestId('scan-log')).toContainText(BARCODE)
  await page.getByRole('button', { name: 'Fertig' }).click()
  await expect(page.getByTestId('item-row')).toHaveCount(1)
  await expect(page.getByTestId('item-row')).toContainText('Hafermilch')
})
