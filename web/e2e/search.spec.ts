import { expect, test, type Page } from './test'
import { addItem as add } from './helpers'

async function createBox(page: Page, name: string): Promise<{ id: string; code: string }> {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill(name)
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

async function addItem(page: Page, name: string, notes = '', barcode = '') {
  await add(page, name, async (sheet) => {
    await sheet.getByTestId('draft-more').click()
    await sheet.getByLabel('Notizen').fill(notes)
    if (barcode) await sheet.getByTestId('barcode-input').fill(barcode)
  })
}

test('replica search is diacritics-insensitive, grouped and offline-ready', async ({ page, context }) => {
  const { id, code } = await createBox(page, 'Vorräte')
  await addItem(page, 'Öl', 'für Salat')
  await addItem(page, 'Hafermilch', 'im Kühlschrank', '4006040197218')

  await page.goto('/search')
  const input = page.locator('[data-testid="search-input"]')
  await input.fill('öl')
  await expect(page.locator('[data-testid="search-items"]')).toContainText('Öl')
  await input.fill('ÖL')
  await expect(page.locator('[data-testid="search-items"]')).toContainText('Öl')
  await input.fill('salat')
  await expect(page.locator('[data-testid="search-result"]').filter({ hasText: 'Öl' }).first()).toBeVisible()
  await input.fill('4006040197218')
  await expect(page.locator('[data-testid="search-result"]').filter({ hasText: 'Hafermilch' }).first()).toBeVisible()

  await input.fill(code.toLowerCase())
  await expect(page.locator('[data-testid="search-boxes"]')).toContainText('Vorräte')

  await context.setOffline(true)
  await input.fill('hafer')
  await expect(page.locator('[data-testid="search-result"]').filter({ hasText: 'Hafermilch' }).first()).toBeVisible()

  await input.fill('   ')
  await expect(page.locator('[data-testid="search-recents"]')).toContainText('Vorräte')
  await page.locator('[data-testid="search-recents"] [data-testid="search-result"]').first().click()
  await expect(page).toHaveURL(new RegExp(`/boxes/${id}$`))
})

// F15-06, #78: typos, umlaut-free spelling and word order, offline.
test('fuzzy search finds typos and umlaut-free spelling offline (F15-06)', async ({ page, context }) => {
  await createBox(page, 'Keller')
  await addItem(page, 'Kichererbsen')
  await addItem(page, 'Olivenöl')
  await addItem(page, 'Hafermilch')

  await page.goto('/search')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  const input = page.locator('[data-testid="search-input"]')
  await context.setOffline(true)
  await input.fill('Kichrebsen')
  await expect(page.locator('[data-testid="search-result"]').filter({ hasText: 'Kichererbsen' }).first()).toBeVisible()
  await expect(page.getByTestId('search-approximate').first()).toHaveText('Ähnlich')
  await input.fill('Oel')
  await expect(page.locator('[data-testid="search-result"]').filter({ hasText: 'Olivenöl' }).first()).toBeVisible()
  await input.fill('Milch Hafer')
  await expect(page.locator('[data-testid="search-result"]').filter({ hasText: 'Hafermilch' }).first()).toBeVisible()
})

// F15-06, #78: an empty result offers "Neu anlegen" with the typed text as the box name.
test('an empty search offers Neu anlegen with the query as the box name (F15-06)', async ({ page }) => {
  await page.goto('/search')
  const query = `Wintersachen ${Date.now()}`
  await page.locator('[data-testid="search-input"]').fill(query)
  await page.getByTestId('search-create').click()
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  await expect(page.getByRole('heading', { name: new RegExp(query) })).toBeVisible()
})

// F15-04, #44
test('recents: a box without a name shows its code, and no dash for a missing place', async ({ page }) => {
  const { code } = await createBox(page, '')
  expect(code).not.toBe('')
  // The list behind shows the code too, so wait for the box page itself.
  await expect(page.getByRole('button', { name: 'Box bearbeiten' })).toBeVisible()
  await page.goto('/search')
  const first = page.locator('[data-testid="search-recents"] [data-testid="search-result"]').first()
  await expect(first).toContainText(code)
  await expect(first).not.toContainText('—')
})
