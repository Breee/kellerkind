import { expect, test, type Page } from './test'
import { addItem as add } from './helpers'

// #81: offline. No "Synchronisierung gestört" banner; the queue shows as a number
// bubble top right, and tapping it lists what will sync.
async function createBox(page: Page, name: string): Promise<void> {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill(name)
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
}

test('offline: no sync-error banner, queue bubble lists pending changes', async ({ page, context }) => {
  await createBox(page, `Offline ${Date.now()}`)
  await add(page, 'Hafermilch')
  await expect(page.getByTestId('pending-bubble')).toHaveCount(0)

  await context.setOffline(true)
  await add(page, 'Eier')

  await expect(page.getByText('Offline', { exact: true })).toBeVisible()
  await expect(page.getByText('Synchronisierung gestört')).toHaveCount(0)
  await expect(page.getByTestId('pending-bubble')).toBeVisible({ timeout: 10_000 })

  await page.getByTestId('pending-bubble').click()
  await expect(page.getByTestId('pending-list')).toBeVisible()
  await expect(page.getByTestId('pending-row').filter({ hasText: 'Eier' })).toHaveCount(1)
  await page.keyboard.press('Escape')

  await context.setOffline(false)
  await expect(page.getByTestId('pending-bubble')).toHaveCount(0, { timeout: 20_000 })
})
