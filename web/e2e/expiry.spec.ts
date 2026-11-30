import { expect, test, type Page } from '@playwright/test'

function dateIn(days: number): string {
  const now = new Date()
  now.setDate(now.getDate() + days)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

async function createBox(page: Page, name: string): Promise<string> {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill(name)
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  return new URL(page.url()).pathname.split('/').pop()!
}

async function addDatedItem(page: Page, name: string, expiry: string) {
  await page.getByRole('button', { name: 'Artikel hinzufügen' }).click()
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel('Ablaufdatum').fill(expiry)
  await page.getByRole('button', { name: 'Speichern' }).click()
  const row = page.locator('[data-testid="item-row"]').filter({ hasText: name })
  await expect(row).toBeVisible()
  return row
}

test('expiry dots, groups and More count use local date-only logic', async ({ page }) => {
  const box = await createBox(page, 'Vorräte')
  const expired = await addDatedItem(page, 'Hafermilch', dateIn(-2))
  const soon = await addDatedItem(page, 'Tomaten', dateIn(3))
  const later = await addDatedItem(page, 'Kichererbsen', dateIn(60))

  await expect(expired.locator('[data-testid^="expiry-dot-"]')).toHaveCount(1)
  await expect(expired.locator('[data-testid^="expiry-dot-"]')).toHaveClass(/bg-destructive/)
  await expect(soon.locator('[data-testid^="expiry-dot-"]')).toHaveClass(/bg-warning/)
  await expect(later.locator('[data-testid^="expiry-dot-"]')).toHaveCount(0)

  await page.goto('/boxes')
  const card = page.getByRole('link').filter({ hasText: 'Vorräte' }).first()
  await expect(card.locator('[data-testid^="box-expiry-dot-"]')).toHaveCount(1)

  await page.goto('/more')
  await expect(page.locator('[data-testid="expiry-count"]')).toHaveText('2')

  await page.goto('/expiry')
  const expiredGroup = page.locator('[data-testid="expiry-group-Abgelaufen"]')
  const soonGroup = page.locator('[data-testid="expiry-group-Bald · 7 Tage"]')
  await expect(expiredGroup).toContainText('Hafermilch')
  await expect(soonGroup).toContainText('Tomaten')
  await expect(page.locator('[data-testid="expiry-row"]').filter({ hasText: 'Kichererbsen' })).toHaveCount(0)

  await page.locator('[data-testid="expiry-row"]').filter({ hasText: 'Hafermilch' }).click()
  await expect(page).toHaveURL(new RegExp(`/boxes/${box}$`))
})

test('clearing an expiry date removes it from /expiry', async ({ page }) => {
  await createBox(page, 'Kühlschrank')
  await addDatedItem(page, 'Joghurt', dateIn(1))
  await page.goto('/expiry')
  await expect(page.locator('[data-testid="expiry-row"]').filter({ hasText: 'Joghurt' })).toBeVisible()

  await page.goto('/boxes')
  await page.getByRole('link').filter({ hasText: 'Kühlschrank' }).first().click()
  await page.getByRole('button', { name: 'Artikel bearbeiten' }).first().click()
  await page.getByLabel('Ablaufdatum').fill('')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByTestId('item-sheet')).toBeHidden()
  await page.goto('/expiry')
  await expect(page.locator('[data-testid="expiry-row"]').filter({ hasText: 'Joghurt' })).toHaveCount(0)
})
