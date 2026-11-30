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

const MM = 96 / 25.4

test('labels keep their size, text stays inside, options change pages', async ({ page }) => {
  await page.addInitScript(() => { window.print = () => { document.body.dataset.printed = 'yes' } })
  await page.goto('/print')
  const labels = page.locator('[data-testid="print-label"]')
  await expect(labels).toHaveCount(30)
  await expect(page.locator('[data-testid="print-summary"]')).toContainText('30 Etiketten · 1 Seite')

  await page.locator('[data-testid="print-amount"]').fill('40')
  await expect(labels).toHaveCount(40)
  await expect(page.locator('[data-testid="print-page"]')).toHaveCount(2)

  // Codes are made on print, not before.
  await page.locator('[data-testid="print-button"]').click()
  await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes', { timeout: 30_000 })
  const codes = await labels.evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.code))
  expect(new Set(codes).size).toBe(40)
  expect(codes.every((code) => /^[A-Z]+-[A-Z]+-\d{3}$/.test(code ?? ''))).toBe(true)

  await page.emulateMedia({ media: 'print' })
  const measure = () => page.evaluate(() => {
    const label = document.querySelector<HTMLElement>('[data-testid="print-label"]')!
    const box = label.getBoundingClientRect()
    const qr = label.querySelector('img')!.getBoundingClientRect()
    const overflow = [...document.querySelectorAll<HTMLElement>('[data-testid="print-label"]')].some((node) => {
      const outer = node.getBoundingClientRect()
      return [...node.querySelectorAll('img, span')].some((child) => {
        const inner = child.getBoundingClientRect()
        return inner.left < outer.left - .5 || inner.right > outer.right + .5 || inner.top < outer.top - .5 || inner.bottom > outer.bottom + .5
      })
    })
    const top = document.querySelector('[data-testid="print-page"]')!.getBoundingClientRect()
    return { width: box.width, height: box.height, qr: qr.width, overflow, page: top.width, perRow:
      [...document.querySelectorAll('[data-testid="print-page"]:first-child [data-testid="print-label"]')]
        .filter((node) => Math.abs(node.getBoundingClientRect().top - box.top) < 1).length }
  })
  const five = await measure()
  expect(five.perRow).toBe(5)
  expect(five.width).toBeCloseTo(38 * MM, 0)
  expect(five.qr).toBeCloseTo(30 * MM, 0)
  expect(five.page).toBeCloseTo(210 * MM, 0)
  expect(five.overflow).toBe(false)

  await page.emulateMedia({ media: 'screen' })
  await page.locator('[data-testid="print-per-row-2"]').click()
  await page.emulateMedia({ media: 'print' })
  const two = await measure()
  expect(two.perRow).toBe(2)
  expect(two.width).toBeCloseTo(five.width, 1)
  expect(two.height).toBeCloseTo(five.height, 1)
  expect(two.qr).toBeCloseTo(five.qr, 1)

  for (const size of ['s', 'l']) {
    await page.emulateMedia({ media: 'screen' })
    await page.locator(`[data-testid="print-size-${size}"]`).click()
    await page.emulateMedia({ media: 'print' })
    expect((await measure()).overflow).toBe(false)
  }
  await expect(page.locator('header')).toBeHidden()
  await expect(page.locator('[data-testid="print-controls"]')).toBeHidden()
  expect((await page.pdf({ preferCSSPageSize: true })).length).toBeGreaterThan(1000)
  await page.emulateMedia({ media: 'screen' })
})

test('box labels carry the box name', async ({ page }) => {
  const { code } = await createBox(page)
  await page.goto('/print')
  await page.locator('[data-testid="print-source-boxes"]').click()
  await expect(page.locator('[data-testid="print-button"]')).toBeDisabled()
  await page.locator('[data-testid="print-select-all"]').click()
  const label = page.locator(`[data-testid="print-label"][data-code="${code}"]`)
  await expect(label).toContainText('Druckbox')
  await expect(label).toContainText(code)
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
