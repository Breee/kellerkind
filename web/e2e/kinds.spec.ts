import { expect, test } from '@playwright/test'
import { addPlace, addRoom } from './helpers'

// F07-05: a place carries the icon and word of its kind wherever it is listed.
test('a freezer looks like a freezer in the location sheet, on the places screen, the box page and in search', async ({ page }) => {
  await addRoom(page, 'Artenkeller')
  await addPlace(page, 'freezer', 'Eistruhe', 0, 0)
  await addPlace(page, 'stack', 'Kistenturm', 8, 8)

  await page.goto('/plan')
  const room = page.getByTestId('plan-link').filter({ hasText: 'Artenkeller' })
  await expect(room.getByTestId('kind-icon')).toHaveAttribute('data-kind', 'room')
  await expect(room.getByRole('img', { name: 'Raum' })).toBeVisible()
  await expect(page.getByTestId('plan-site').first().getByTestId('kind-icon').first()).toHaveAttribute('data-kind', 'site')

  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('Erbsenbox')
  await page.getByTestId('location-picker').click()
  const option = (name: string) => page.getByTestId('location-option').or(page.getByTestId('plan-pick-block')).filter({ hasText: name })
  await page.getByTestId('location-option').filter({ hasText: 'Zuhause' }).click()
  await expect(option('Artenkeller').getByTestId('kind-icon')).toHaveAttribute('data-kind', 'room')
  await expect(option('Artenkeller').getByTestId('kind-word')).toHaveText('Raum')
  await option('Artenkeller').click()
  await expect(page.getByTestId('picker-title')).toHaveText('Artenkeller')
  await expect(option('Kistenturm').getByTestId('kind-icon')).toHaveAttribute('data-kind', 'stack')
  await expect(option('Eistruhe').getByTestId('kind-icon')).toHaveAttribute('data-kind', 'freezer')
  await option('Eistruhe').click()
  await expect(page.getByTestId('location-picker').getByTestId('kind-icon')).toHaveAttribute('data-kind', 'freezer')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  await expect(page.getByRole('button', { name: 'Box bearbeiten' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Tiefkühltruhe' }).first()).toBeVisible()

  await page.goto('/search')
  await page.getByTestId('search-input').fill('Erbsenbox')
  const result = page.getByTestId('search-result').filter({ hasText: 'Erbsenbox' })
  await expect(result.getByTestId('search-where')).toContainText('Eistruhe')
  await expect(result.getByTestId('kind-icon')).toHaveAttribute('data-kind', 'freezer')
})
