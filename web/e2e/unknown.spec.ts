import { expect, test } from './test'
import QRCode from 'qrcode'

function freshCode(): string {
  return `TEST-${crypto.randomUUID().replaceAll('-', '').slice(0, 20).toUpperCase()}`
}

async function expectAssignedCode(page: import('@playwright/test').Page, code: string, name: string) {
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}$/)
  await expect(page.getByRole('heading', { name: new RegExp(name) })).toBeVisible()
  await expect(page.locator('span.code').filter({ hasText: new RegExp(`^${code}$`) }).first()).toBeVisible()
  await page.goto(`/b/${code}`)
  await expect(page.getByRole('heading', { name: new RegExp(name) })).toBeVisible()
  await expect(page.getByTestId('unknown-code')).toHaveCount(0)
}

// F10-03: a freshly printed label can be used before its code is in the replica.
test('a valid unknown code creates a box with that exact code', async ({ page }) => {
  const code = freshCode()
  await page.goto(`/b/${code}`)
  const sheet = page.getByTestId('create-box-sheet')
  await expect(sheet).toBeVisible()
  await expect(sheet).toContainText(code)
  await expect(page.getByTestId('own-code')).toHaveValue(code)
  await expect(sheet).toContainText('noch keiner Box zugeordnet')
  await page.getByLabel('Name (optional)').fill('Testetikett')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expectAssignedCode(page, code, 'Testetikett')
})

test('a valid unknown code also creates a box offline', async ({ page, context }) => {
  const code = freshCode()
  await page.goto('/scan')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await context.setOffline(true)
  await page.goto(`/b/${code}`)
  await expect(page.getByTestId('create-box-sheet')).toBeVisible()
  await page.getByLabel('Name (optional)').fill('Offline-Etikett')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expectAssignedCode(page, code, 'Offline-Etikett')
})

test('a configured-origin QR creates offline after a cold start', async ({ page, context }) => {
  const code = freshCode()
  await page.goto('/scan')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await page.evaluate(() => {
    if (localStorage.getItem('kellerkind-public-origin') !== 'http://localhost:8092') throw new Error('public origin missing')
    localStorage.setItem('kellerkind-public-origin', 'https://labels.kellerkind.test')
  })
  await context.setOffline(true)
  await page.reload()
  const png = await QRCode.toBuffer(`https://labels.kellerkind.test/b/${code}`, { width: 400, margin: 4 })
  await page.getByTestId('scan-file').setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByTestId('own-code')).toHaveValue(code)
  await page.getByLabel('Name (optional)').fill('Kaltstart')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expectAssignedCode(page, code, 'Kaltstart')
})

// F10-04: an invalid code says why and offers scan, type and search.
test('an invalid code says why and offers scan, type and search', async ({ page }) => {
  await page.goto('/b/ab')
  const card = page.getByTestId('unknown-code')
  await expect(card).toContainText('Kein Kellerkind-Etikett')
  await expect(card).toContainText('AB')
  await expect(page.getByTestId('unknown-why')).toContainText('gehört zu keiner Box')

  await page.getByTestId('unknown-type').click()
  const field = page.getByTestId('unknown-manual').getByLabel('Code eingeben')
  await expect(field).toBeFocused()
  await field.fill('a')
  await field.press('Enter')
  await expect(page.getByTestId('unknown-manual').getByRole('alert')).not.toBeEmpty()
  await expect(page).toHaveURL(/\/b\/ab$/)
  await field.fill('https://example.com/b/ABC')
  await field.press('Enter')
  await expect(page.getByTestId('unknown-code')).toContainText('https://example.com/b/ABC')
  await expect(page.getByTestId('unknown-code')).toContainText('Kein Kellerkind-Etikett')
  await page.getByTestId('unknown-type').click()
  await page.getByTestId('unknown-manual').getByRole('textbox').fill('no label here')
  await page.getByTestId('unknown-manual').getByRole('textbox').press('Enter')
  await expect(page.getByTestId('unknown-code')).toContainText('no label here')
  await expect(page.getByTestId('unknown-code')).toContainText('Kein Kellerkind-Etikett')
  await page.getByTestId('unknown-type').click()
  await page.getByTestId('unknown-manual').getByRole('textbox').fill('auch-nicht-123')
  await field.press('Enter')
  await expect(page).toHaveURL(/\/b\/AUCH-NICHT-123$/)
  await expect(page.getByTestId('create-box-sheet')).toContainText('AUCH-NICHT-123')

  await page.goto('/b/ab')
  await page.getByTestId('unknown-search').click()
  await expect(page).toHaveURL(/\/search$/)
  await page.goBack()
  await page.getByTestId('unknown-scan').click()
  await expect(page).toHaveURL(/\/scan$/)
})

test('a rejected QR cannot collide with a box code and stays unrelated offline', async ({ page, context }) => {
  await page.goto('/b/INVALID')
  await page.getByLabel('Name (optional)').fill('Echter Code')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('heading', { name: /Echter Code/ })).toBeVisible()
  await page.goto('/scan')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await context.setOffline(true)
  const png = await QRCode.toBuffer('https://example.com/b/INVALID', { width: 400, margin: 4 })
  await page.getByTestId('scan-file').setInputFiles({ name: 'foreign.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByTestId('unknown-code')).toContainText('https://example.com/b/INVALID')
  await expect(page.getByTestId('unknown-code')).toContainText('Kein Kellerkind-Etikett')
  await expect(page.getByRole('heading', { name: /Echter Code/ })).toHaveCount(0)
})
