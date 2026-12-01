import { expect, test } from '@playwright/test'
import { addPlace, addRoom } from './helpers'

test('box form uses a phone sheet for the location path picker', async ({ page }) => {
  await addRoom(page, 'Flur')
  await addPlace(page, 'shelf', 'Regal 2', 0, 0)

  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('Regalbox')
  await page.locator('[data-testid="location-picker"]').click()

  const sheet = page.locator('[data-testid="location-sheet"]')
  await expect(sheet).toBeVisible()
  await expect(sheet.locator('[data-testid="location-option"]').filter({ hasText: 'Flur' })).toBeVisible()
  await sheet.locator('[data-testid="location-option"]').filter({ hasText: 'Regal 2' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.locator('[data-testid="location-picker"]')).toContainText('Zuhause / Flur / Regal 2')

  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  await expect(page.locator('main')).toContainText('Zuhause / Flur / Regal 2')
})

test('picker offers Unknown and keeps a box without location', async ({ page }) => {
  await addRoom(page, 'Waschküche')
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('Ohne Ort')
  await page.locator('[data-testid="location-picker"]').click()
  await page.locator('[data-testid="location-option-unknown"]').click()
  await expect(page.locator('[data-testid="location-picker"]')).toContainText('Ort unbekannt')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
})
