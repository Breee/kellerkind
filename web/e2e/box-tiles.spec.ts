import { expect, test, type Page } from './test'
import { addItem as add } from './helpers'

// F23-01/02/03, #77: the list/tiles switch and the icon tiles.
async function createBox(page: Page, name: string): Promise<string> {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill(name)
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  return new URL(page.url()).pathname.split('/').pop()!
}

test('box view switches between list and icon tiles per device (F23-01, F23-02)', async ({ page }) => {
  const name = `Tiles ${Date.now()}`
  await createBox(page, name)
  await expect(page.getByRole('button', { name: 'Artikel hinzufügen', exact: true })).toBeVisible()
  await add(page, 'Hafermilch')
  await add(page, 'Eier')

  await expect(page.getByTestId('view-list')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('item-row')).toHaveCount(2)

  await page.getByTestId('view-tiles').click()
  await expect(page.getByTestId('view-tiles')).toHaveAttribute('aria-pressed', 'true')
  const tiles = page.getByTestId('item-tile')
  await expect(tiles).toHaveCount(2)
  await expect(tiles.filter({ hasText: 'Hafermilch' })).toHaveCount(1)
  await expect(page.getByTestId('item-row')).toHaveCount(0)

  // F23-02: tap opens the item sheet.
  await tiles.filter({ hasText: 'Eier' }).click()
  await expect(page.getByTestId('item-sheet')).toBeVisible()
  await page.keyboard.press('Escape')

  // F23-01: the choice survives a reload on the same device.
  await page.reload()
  await expect(page.getByTestId('view-tiles')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('item-tile')).toHaveCount(2)
})

test('an item keeps a chosen icon, and Automatisch returns to the suggestion (F23-04)', async ({ page }) => {
  await createBox(page, `Icon ${Date.now()}`)
  await add(page, 'Spaghetti')
  await page.getByTestId('view-tiles').click()
  const icon = page.getByTestId('item-tile-icon')
  await expect(icon).toHaveAttribute('style', /spaghetti\.svg/)

  await page.getByTestId('item-tile').click()
  await page.getByTestId('icon-pick').click()
  await page.getByTestId('icon-search').fill('cookie')
  await page.getByTestId('icon-cookie').click()
  await page.getByTestId('item-sheet').getByRole('button', { name: 'Speichern' }).click()
  await expect(icon).toHaveAttribute('style', /cookie\.svg/)

  await page.reload()
  await expect(page.getByTestId('item-tile-icon')).toHaveAttribute('style', /cookie\.svg/)

  await page.getByTestId('item-tile').click()
  await page.getByTestId('icon-pick').click()
  await page.getByTestId('icon-auto').click()
  await page.getByTestId('item-sheet').getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByTestId('item-tile-icon')).toHaveAttribute('style', /spaghetti\.svg/)
})
