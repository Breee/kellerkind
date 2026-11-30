import { expect, test, type Page } from '@playwright/test'
import QRCode from 'qrcode'

const BARCODE = '4006040197218'

async function createBox(page: Page, name: string) {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill(name)
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
}

test('new item shows the scanner first; auto-name fills in after reconnect', async ({ page, context }) => {
  await createBox(page, 'AutoName')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.route(`**/api/lookup/barcode/${BARCODE}`, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ barcode: BARCODE, product_name: 'Hafermilch', brand: '', quantity: '' }) }))
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Artikel hinzufügen' }).click()
  const sheet = page.getByTestId('item-sheet')
  await expect(sheet.getByTestId('item-scanner')).toBeVisible()
  const scannerBox = await sheet.getByTestId('item-scanner').boundingBox()
  const nameBox = await sheet.getByLabel('Name', { exact: true }).boundingBox()
  expect(scannerBox!.y).toBeLessThan(nameBox!.y)
  await sheet.getByTestId('add-mode-manual').click()
  await expect(sheet.getByTestId('item-scanner')).toHaveCount(0)
  await expect(sheet.getByLabel('Name', { exact: true })).toBeFocused()
  await expect(sheet.getByTestId('barcode-input')).toHaveCount(0)
  await expect(sheet.getByTestId('auto-name')).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Abbrechen' }).click()
  await page.getByRole('button', { name: 'Artikel hinzufügen' }).click()
  await expect(sheet.getByTestId('item-scanner')).toHaveCount(0)
  await sheet.getByTestId('add-mode-scan').click()
  await expect(sheet.getByTestId('item-scanner')).toBeVisible()
  await expect(sheet.getByTestId('auto-name')).toBeChecked()
  await sheet.getByTestId('barcode-input').fill(BARCODE)
  await sheet.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByTestId('item-row')).toContainText('Name folgt')
  await context.setOffline(false)
  await expect(page.getByTestId('item-row')).toContainText('Hafermilch', { timeout: 15_000 })
})

test('without auto-name an empty name is refused; a typed name stays', async ({ page }) => {
  await createBox(page, 'TypedName')
  let calls = 0
  await page.route(`**/api/lookup/barcode/${BARCODE}`, (route) => {
    calls += 1
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not_found', message: '' }) })
  })
  await page.getByRole('button', { name: 'Artikel hinzufügen' }).click()
  const sheet = page.getByTestId('item-sheet')
  await sheet.getByTestId('auto-name').uncheck()
  await sheet.getByRole('button', { name: 'Speichern' }).click()
  await expect(sheet).toBeVisible()
  await sheet.getByLabel('Name', { exact: true }).fill('Meine Bohnen')
  await sheet.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByTestId('item-row')).toContainText('Meine Bohnen')
  expect(calls).toBe(0)
})

test('an item is deleted from its row after a confirm', async ({ page }) => {
  await createBox(page, 'DeleteRow')
  await page.getByRole('button', { name: 'Artikel hinzufügen' }).click()
  await page.getByTestId('item-sheet').getByLabel('Name', { exact: true }).fill('Weg damit')
  await page.getByTestId('item-sheet').getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByTestId('item-row')).toHaveCount(1)
  await page.getByTestId('item-delete-open').click()
  await page.getByTestId('item-delete-confirm').click()
  await expect(page.getByTestId('item-row')).toHaveCount(0)
})

test('a picture of a QR code opens its code screen', async ({ page }) => {
  await page.goto('/scan')
  const png = await QRCode.toBuffer('https://kellerkind.local/b/ABCDEFGH12', { width: 400, margin: 4 })
  await page.getByTestId('scan-file').setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer: png })
  await expect(page).toHaveURL(/\/b\/ABCDEFGH12$/)
  await page.goto('/scan')
  const blank = await QRCode.toBuffer('no label here', { width: 200 })
  await page.getByTestId('scan-file').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: blank })
  await expect(page.getByTestId('scan-file-error')).toBeVisible()
})
