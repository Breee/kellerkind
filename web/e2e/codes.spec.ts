import { expect, test } from '@playwright/test'

test('own code at creation, change keeps the old label working, taken code is refused, icon shows', async ({ page }) => {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('Wintersachen')
  await page.getByTestId('own-code').fill('Winter Jacken')
  await page.getByTestId('icon-change').click()
  await page.getByTestId('icon-snowflake').click()
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  await expect(page.getByTestId('box-icon')).toBeVisible()
  await expect(page.getByText('WINTER-JACKEN').first()).toBeVisible()

  await page.goto('/b/WINTER-JACKEN')
  await expect(page.getByRole('heading', { name: 'Wintersachen' })).toBeVisible()

  await page.getByRole('button', { name: 'Box bearbeiten' }).click()
  await page.getByTestId('own-code').fill('ski-kiste')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('img', { name: 'QR-Code: SKI-KISTE' })).toBeVisible()
  await expect(page.getByText('Altes Etikett, ersetzt')).toBeVisible()
  for (const code of ['SKI-KISTE', 'WINTER-JACKEN']) {
    await page.goto(`/b/${code}`)
    await expect(page.getByRole('heading', { name: 'Wintersachen' })).toBeVisible()
  }

  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByTestId('own-code').fill('ski kiste')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByText('Dieser Code ist bereits vergeben.')).toBeVisible()
  await page.getByTestId('own-code').fill('a')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByText('Ein Code hat 3 bis 32 Zeichen')).toBeVisible()
  await page.getByTestId('own-code').fill('')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  await expect(page.locator('.code').filter({ hasText: /^[A-Z]+-[A-Z]+-\d{3}$/ }).first()).toBeVisible()
})
