import { expect, test, type Page } from '@playwright/test'

async function addLocation(page: Page, name: string, childOf?: string) {
  if (childOf) {
    await page.locator('[data-testid="location-row"]').filter({ hasText: childOf })
      .getByRole('button', { name: 'Unterort hinzufügen' }).click()
  } else {
    await page.getByRole('button', { name: 'Ort hinzufügen' }).click()
  }
  await page.getByLabel('Name').fill(name)
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.locator('[data-testid="location-row"]').filter({ hasText: name })).toBeVisible()
}

test('box form uses a phone sheet for the location path picker', async ({ page }) => {
  await page.goto('/more/locations')
  await addLocation(page, 'Haus')
  await addLocation(page, 'Regal 2', 'Haus')

  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('Regalbox')
  await page.locator('[data-testid="location-picker"]').click()

  const sheet = page.locator('[data-testid="location-sheet"]')
  await expect(sheet).toBeVisible()
  await expect(sheet.locator('[data-testid="location-option"]').filter({ hasText: 'Haus' })).toBeVisible()
  await sheet.locator('[data-testid="location-option"]').filter({ hasText: 'Regal 2' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.locator('[data-testid="location-picker"]')).toContainText('Haus / Regal 2')

  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  await expect(page.locator('main')).toContainText('Haus / Regal 2')
})

test('picker offers Unknown and keeps a box without location', async ({ page }) => {
  await page.goto('/more/locations')
  await addLocation(page, 'Keller')
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('Ohne Ort')
  await page.locator('[data-testid="location-picker"]').click()
  await page.locator('[data-testid="location-option-unknown"]').click()
  await expect(page.locator('[data-testid="location-picker"]')).toContainText('Ort unbekannt')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
})
