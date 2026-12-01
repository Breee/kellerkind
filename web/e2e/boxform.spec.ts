import { expect, test, type Locator } from '@playwright/test'

// F08-01: save stays in reach in the box sheet, the symbols are folded and named.
async function inView(locator: Locator) {
  const box = await locator.boundingBox()
  const view = locator.page().viewportSize()!
  return !!box && box.y >= 0 && box.y + box.height <= view.height
}

test('box sheet: save is in view at all times, symbols are folded and have names', async ({ page }) => {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  const sheet = page.locator('dialog[open]')
  const save = sheet.getByRole('button', { name: 'Speichern' })
  await expect(save).toBeVisible()
  expect(await sheet.evaluate((dialog) => dialog.scrollHeight > dialog.clientHeight)).toBe(true)
  expect(await inView(save)).toBe(true)
  expect(await inView(sheet.getByTestId('box-form-actions').getByRole('button', { name: 'Abbrechen' }))).toBe(true)

  await expect(sheet.getByTestId('icon-list')).toHaveCount(0)
  await expect(sheet.getByTestId('icon-current')).toHaveText('Kein Symbol')
  await sheet.getByTestId('icon-change').click()
  const icons = sheet.locator('[data-testid="icon-list"] button')
  await expect(icons).toHaveCount(31)
  const labels = await icons.evaluateAll((list) => list.map((button) => button.getAttribute('aria-label') ?? ''))
  expect(labels.every((label) => label !== '' && !label.startsWith('icon.'))).toBe(true)
  expect(new Set(labels).size).toBe(31)
  await expect(sheet.getByTestId('icon-snowflake')).toHaveAttribute('aria-label', 'Schneeflocke')
  expect(await inView(save)).toBe(true)

  await sheet.evaluate((dialog) => dialog.scrollTo(0, dialog.scrollHeight))
  expect(await inView(save)).toBe(true)
  await sheet.getByTestId('icon-snowflake').click()
  await expect(sheet.getByTestId('icon-list')).toHaveCount(0)
  await expect(sheet.getByTestId('icon-current')).toHaveText('Schneeflocke')
  await expect(sheet.getByTestId('icon-change')).toBeFocused()
  await sheet.evaluate((dialog) => dialog.scrollTo(0, 0))
  expect(await inView(save)).toBe(true)

  await sheet.getByLabel('Name (optional)').fill('Skisachen')
  await save.click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)

  await page.getByRole('button', { name: 'Box bearbeiten' }).click()
  const edit = page.locator('dialog[open]')
  await expect(edit.getByTestId('icon-current')).toHaveText('Schneeflocke')
  expect(await inView(edit.getByRole('button', { name: 'Speichern' }))).toBe(true)
})
