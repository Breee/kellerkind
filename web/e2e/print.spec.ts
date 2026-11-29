import { expect, test, type Page } from '@playwright/test'

async function createBox(page: Page): Promise<{ id: string; code: string }> {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('Druckbox')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  const id = new URL(page.url()).pathname.split('/').pop()!
  const code = await page.evaluate((boxId) => new Promise<string>((resolve, reject) => {
    const request = indexedDB.open('kellerkind-replica')
    request.onsuccess = () => {
      const all = request.result.transaction('codes', 'readonly').objectStore('codes').getAll()
      all.onsuccess = () => resolve((all.result as { box_id: string; code: string }[])
        .find((row) => row.box_id === boxId)?.code ?? '')
      all.onerror = () => reject(all.error)
    }
    request.onerror = () => reject(request.error)
  }), id)
  return { id, code }
}

test('sheet previews 24 then 40 distinct codes with A4 print styles', async ({ page }) => {
  await page.goto('/print')
  await expect(page.locator('[data-testid="print-label"]')).toHaveCount(24, { timeout: 30_000 })
  const first = await page.locator('[data-testid="print-label"]').evaluateAll((nodes) =>
    nodes.map((node) => (node as HTMLElement).dataset.code))
  expect(new Set(first).size).toBe(24)
  expect(first.every((code) => /^[0-9A-Z]{10}$/.test(code ?? ''))).toBe(true)

  await page.locator('[data-testid="print-layout-40"]').click()
  await expect(page.locator('[data-testid="print-label"]')).toHaveCount(40, { timeout: 30_000 })
  await page.emulateMedia({ media: 'print' })
  const grid = page.locator('.print-grid')
  await expect(grid).toHaveCSS('display', 'grid')
  const columns = await grid.evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(' ').length)
  expect(columns).toBe(5)
  const labelBox = await page.locator('[data-testid="print-label"]').first().boundingBox()
  expect(labelBox!.height).toBeGreaterThan(100)
  const qrBox = await page.locator('[data-testid="print-label"] img.qr-print').first().boundingBox()
  expect(qrBox!.width).toBeGreaterThan(90) // ≥26 mm at 96 dpi
  await expect(page.locator('header')).toBeHidden()
  await expect(page.locator('[data-testid="print-controls"]')).toBeHidden()
  expect((await page.pdf()).length).toBeGreaterThan(1000)
  await page.emulateMedia({ media: 'screen' })
})

test('single label prints the box QR at ≥40 mm', async ({ page }) => {
  const { id, code } = await createBox(page)
  await page.goto(`/boxes/${id}/print`)
  await expect(page.locator('[data-testid="single-label"]')).toBeVisible()
  await expect(page.locator('[data-testid="single-label"]')).toContainText(code)
  await page.emulateMedia({ media: 'print' })
  const qr = page.locator('[data-testid="single-label"] img.qr-print')
  const box = await qr.boundingBox()
  expect(box!.width).toBeGreaterThan(150) // ≥40 mm at 96 dpi
  expect((await page.pdf()).length).toBeGreaterThan(1000)
  await page.emulateMedia({ media: 'screen' })
})
