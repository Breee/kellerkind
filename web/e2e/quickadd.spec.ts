import { expect, test, type Page } from './test'
import QRCode from 'qrcode'
import { addItem, closeAdd, openAdd } from './helpers'

// Keep this barcode independent: the real shared server remembers household names across tests.
const BARCODE = '4006040197225'

async function createBox(page: Page, name: string) {
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill(name)
  await page.getByRole('button', { name: 'Speichern' }).last().click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
}

test('a box without section asks for the item type once', async ({ page }) => {
  await createBox(page, 'Typfrage')
  await page.getByRole('button', { name: 'Artikel hinzufügen' }).click()
  const sheet = page.getByTestId('item-sheet')
  for (const type of ['pantry', 'freezer', 'clothes', 'things', 'supplies']) await expect(sheet.getByTestId(`type-${type}`)).toBeVisible()
  await sheet.getByTestId('type-things').click()
  await expect(sheet.getByTestId('draft-card')).toBeVisible()
  await expect(sheet.getByTestId('item-scanner')).toHaveCount(0)
  await expect(sheet.getByTestId('draft-expiry')).toHaveCount(0)
  await closeAdd(page)
  await page.getByRole('button', { name: 'Artikel hinzufügen' }).click()
  await expect(sheet.getByTestId('draft-card')).toBeVisible()
  await expect(sheet.getByTestId('type-things')).toHaveCount(0)
})

test('pantry: scanner first, typing is remembered, the sheet stays open, undo removes', async ({ page }) => {
  await createBox(page, 'Vorratsbox')
  const sheet = await openAdd(page, { manual: false })
  const scannerBox = await sheet.getByTestId('item-scanner').boundingBox()
  const nameBox = await sheet.getByLabel('Name', { exact: true }).boundingBox()
  expect(scannerBox!.y).toBeLessThan(nameBox!.y)
  await sheet.getByTestId('add-mode-manual').click()
  await expect(sheet.getByTestId('item-scanner')).toHaveCount(0)

  await sheet.getByLabel('Name', { exact: true }).fill('Bohnen')
  await sheet.getByTestId('draft-plus').click()
  await sheet.getByTestId('date-1y').click()
  await sheet.getByTestId('add-save').click()
  await expect(sheet.getByTestId('saved-check')).toBeVisible()
  await expect(sheet.getByTestId('draft-card')).toHaveCount(0) // nothing new until asked
  await sheet.getByTestId('save-another').click()
  await expect(sheet.getByTestId('saved-list')).toContainText('Bohnen')
  await expect(sheet.getByLabel('Name', { exact: true })).toHaveValue('')
  await sheet.getByLabel('Name', { exact: true }).fill('Linsen')
  await sheet.getByTestId('add-save').click()
  await expect(sheet.getByTestId('saved-check')).toBeVisible()
  await expect(sheet.getByTestId('draft-card')).toHaveCount(0) // nothing new until asked
  await sheet.getByTestId('save-another').click()
  await expect(sheet.getByTestId('undo')).toHaveCount(2)
  await sheet.getByTestId('saved-list').locator('div', { hasText: 'Linsen' }).getByTestId('undo').click()
  await expect(sheet.getByTestId('undo')).toHaveCount(1)
  await closeAdd(page)
  await expect(page.getByTestId('item-row')).toHaveCount(1)
  await expect(page.getByTestId('item-row')).toContainText('Bohnen')
  await expect(page.getByTestId('item-row')).toHaveAttribute('data-new', /.*/)

  await page.getByRole('button', { name: 'Artikel hinzufügen' }).click()
  await expect(sheet.getByTestId('draft-card')).toBeVisible()
  await expect(sheet.getByTestId('item-scanner')).toHaveCount(0) // typing was remembered
  await sheet.getByTestId('add-save').click() // empty name is refused
  await expect(sheet.getByTestId('undo')).toHaveCount(0)
})

test('a barcode without a name is named after reconnect, and known at once the next time', async ({ page, context }) => {
  await createBox(page, 'AutoName')
  await page.evaluate(() => navigator.serviceWorker.ready)
  let calls = 0
  await page.route(`**/api/lookup/barcode/${BARCODE}`, (route) => {
    calls += 1
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ barcode: BARCODE, product_name: 'Hafermilch', brand: '', quantity: '' }) })
  })
  await context.setOffline(true)
  let sheet = await openAdd(page)
  await sheet.getByTestId('draft-more').click()
  await sheet.getByTestId('barcode-input').fill(BARCODE)
  await closeAdd(page)
  await expect(page.getByTestId('item-row')).toContainText('Name folgt')
  await context.setOffline(false)
  await expect(page.getByTestId('item-row')).toContainText('Hafermilch', { timeout: 15_000 })
  const before = calls

  // Bought again, no network: the household already knows this barcode.
  await context.setOffline(true)
  sheet = await openAdd(page)
  await sheet.getByTestId('draft-more').click()
  await sheet.getByTestId('barcode-input').fill(BARCODE)
  await sheet.getByTestId('barcode-input').blur()
  await expect(sheet.getByLabel('Name', { exact: true })).toHaveValue('Hafermilch')
  await sheet.getByTestId('date-6m').click()
  await closeAdd(page)
  await expect(page.getByTestId('item-row')).toHaveCount(2) // other date, own item
  expect(calls).toBe(before)
  await context.setOffline(false)
})

test('freezer: a kind suggests the best-by date from the freezing date', async ({ page }) => {
  await createBox(page, 'Truhe')
  const sheet = await openAdd(page, { type: 'freezer' })
  await sheet.getByTestId('frozen-on').fill('2026-01-31')
  await sheet.getByTestId('kind-meat').click()
  await expect(sheet.getByTestId('draft-expiry')).toHaveValue('2026-05-31')
  await sheet.getByTestId('kind-vegetables').click()
  await expect(sheet.getByTestId('draft-expiry')).toHaveValue('2026-11-30')
  await sheet.getByLabel('Name', { exact: true }).fill('Erbsen')
  await closeAdd(page)
  await expect(page.getByTestId('item-extras')).toContainText('Gemüse')
})

test('clothes: size, person and season, no barcode and no date', async ({ page }) => {
  await createBox(page, 'Kleiderbox')
  let sheet = await openAdd(page, { type: 'clothes' })
  await expect(sheet.getByTestId('add-mode-scan')).toHaveCount(0)
  await expect(sheet.getByTestId('draft-expiry')).toHaveCount(0)
  await sheet.getByLabel('Name', { exact: true }).fill('Skijacke')
  await sheet.getByLabel('Größe').fill('M')
  await sheet.getByLabel('Für wen').fill('Mia')
  await sheet.getByTestId('season-winter').click()
  await sheet.getByTestId('draft-more').click()
  await expect(sheet.getByTestId('barcode-input')).toHaveCount(0)
  await closeAdd(page)
  await expect(page.getByTestId('item-extras')).toContainText('M · Mia · Winter')
  sheet = await openAdd(page, { type: 'clothes' })
  await expect(sheet.getByLabel('Für wen')).toHaveValue('Mia') // remembered for the next piece
})

test('supplies: opened is kept; a section decides the type', async ({ page }) => {
  await page.goto('/more/settings')
  await page.getByRole('button', { name: 'Kategorie hinzufügen' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Farben')
  await page.getByTestId('section-type').selectOption('supplies')
  await page.getByRole('button', { name: 'Speichern' }).last().click()
  await expect(page.getByTestId('section-row').filter({ hasText: 'Farben' })).toContainText('Verbrauch')
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('Lackdosen')
  await page.getByLabel('Kategorie').selectOption({ label: 'Farben' })
  await page.getByRole('button', { name: 'Speichern' }).last().click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  await page.getByRole('button', { name: 'Artikel hinzufügen' }).click()
  const sheet = page.getByTestId('item-sheet')
  await expect(sheet.getByTestId('draft-card')).toBeVisible() // no type question
  await sheet.getByTestId('add-mode-manual').click()
  await sheet.getByLabel('Name', { exact: true }).fill('Wandfarbe weiß')
  await sheet.getByTestId('opened').check()
  await closeAdd(page)
  await expect(page.getByTestId('item-extras')).toContainText('Angebrochen')

  // KK-UI-08: a refused delete says why inside the sheet.
  await page.goto('/more/settings')
  await page.getByTestId('section-row').filter({ hasText: 'Farben' }).getByTestId('section-more').click()
  const menu = page.getByTestId('section-menu')
  await menu.getByTestId('section-delete').click()
  await expect(menu).toContainText('Eine Kategorie mit Boxen kann nicht gelöscht werden')
  await expect(page.getByTestId('confirm')).toHaveCount(0)
})

test('an item is deleted via select mode after a confirm', async ({ page }) => {
  await createBox(page, 'DeleteRow')
  await addItem(page, 'Weg damit')
  await expect(page.getByTestId('item-row')).toHaveCount(1)
  await page.getByTestId('select-mode').click()
  await page.getByTestId('item-select').check()
  await page.getByTestId('selection-delete').click()
  await page.getByTestId('item-delete-confirm').click()
  await expect(page.getByTestId('item-row')).toHaveCount(0)
})

test('a picture of a QR code opens its code screen', async ({ page }) => {
  await page.goto('/scan')
  const png = await QRCode.toBuffer(`${new URL(page.url()).origin}/b/ABCDEFGH12`, { width: 400, margin: 4 })
  await page.getByTestId('scan-file').setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer: png })
  await expect(page).toHaveURL(/\/b\/ABCDEFGH12$/)
  await page.goto('/scan')
  const localLabel = await QRCode.toBuffer('https://kellerkind.localhost/b/LOCALHOST12', { width: 400, margin: 4 })
  await page.getByTestId('scan-file').setInputFiles({ name: 'local-label.png', mimeType: 'image/png', buffer: localLabel })
  await expect(page).toHaveURL(/\/b\/LOCALHOST12$/)
  await expect(page.getByTestId('create-box-sheet')).toBeVisible()
  await page.goto('/scan')
  const blank = await QRCode.toBuffer('no label here', { width: 200 })
  await page.getByTestId('scan-file').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: blank })
  await expect(page.getByTestId('unknown-code')).toContainText('no label here')
  await page.goto('/scan')
  const foreign = await QRCode.toBuffer('https://example.com/b/ABCDEFGH12', { width: 400, margin: 4 })
  await page.getByTestId('scan-file').setInputFiles({ name: 'foreign.png', mimeType: 'image/png', buffer: foreign })
  await expect(page.getByTestId('own-code')).toHaveValue('ABCDEFGH12')
  await expect(page.getByTestId('create-box-sheet')).toBeVisible()
})

test('the search button next to the name says where it is already stored', async ({ page }) => {
  await createBox(page, 'Regal links')
  await addItem(page, 'Kichererbsen', undefined, { type: 'pantry' })
  await createBox(page, 'Regal rechts')
  const sheet = await openAdd(page, { type: 'pantry' })
  const name = sheet.getByLabel('Name', { exact: true })
  await expect(name).not.toHaveAttribute('list', /.+/)
  await expect(sheet.getByTestId('name-search')).toBeDisabled()
  await name.fill('kicher')
  await sheet.getByTestId('name-search').click()
  await expect(sheet.getByTestId('name-hits')).toContainText('Kichererbsen (1) liegt in Regal links')
  await name.fill('Quinoa')
  await expect(sheet.getByTestId('name-hits')).toHaveCount(0)
  await sheet.getByTestId('name-search').click()
  await expect(sheet.getByTestId('name-hits')).toContainText('Noch nirgends eingelagert.')
  await sheet.getByTestId('add-save').click()
  await expect(sheet.getByTestId('saved-check')).toBeVisible()
  await expect(sheet.getByTestId('draft-card')).toHaveCount(0) // nothing new until asked
  await sheet.getByTestId('save-another').click()
  await expect(sheet.getByTestId('saved-list')).toContainText('Quinoa')
  await expect(name).toHaveValue('')
  await name.fill('quin')
  await sheet.getByTestId('name-search').click()
  await expect(sheet.getByTestId('hit-here')).toHaveText('Regal rechts – diese Box')
  await expect(sheet.getByTestId('hit-link')).toHaveCount(0)
  await name.fill('kicher')
  await sheet.getByTestId('name-search').click()
  await sheet.getByTestId('hit-link').filter({ hasText: 'Regal links' }).first().click()
  await expect(page.getByRole('heading', { name: 'Regal links' })).toBeVisible()
  await expect(page.getByTestId('item-sheet')).toHaveCount(0)
})

// F20-02, F20-11: one box holds items of several types; each item keeps its own.
test('jam and socks in one box, each with its own fields', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await createBox(page, 'Mischbox')
  const sheet = await openAdd(page, { type: 'pantry' })
  await expect(sheet.getByTestId('item-type-pantry')).toHaveAttribute('aria-pressed', 'true')
  for (const type of ['pantry', 'freezer', 'clothes', 'things', 'supplies']) {
    expect((await sheet.getByTestId(`item-type-${type}`).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
  await sheet.getByLabel('Name', { exact: true }).fill('Marmelade')
  await sheet.getByTestId('date-1y').click()
  await sheet.getByTestId('add-save').click()
  await expect(sheet.getByTestId('saved-check')).toBeVisible()
  await expect(sheet.getByTestId('draft-card')).toHaveCount(0) // nothing new until asked
  await sheet.getByTestId('save-another').click()
  await expect(sheet.getByTestId('saved-list')).toContainText('Marmelade')

  await sheet.getByLabel('Name', { exact: true }).fill('Socken')
  await sheet.getByTestId('item-type-clothes').click()
  await expect(sheet.getByTestId('draft-expiry')).toHaveCount(0)
  await expect(sheet.getByLabel('Größe')).toBeVisible()
  await expect(sheet.getByLabel('Name', { exact: true })).toHaveValue('Socken')
  await sheet.getByLabel('Größe').fill('42')
  await sheet.getByTestId('season-winter').click()
  await sheet.getByTestId('add-save').click()
  await expect(sheet.getByTestId('saved-check')).toBeVisible()
  await expect(sheet.getByTestId('draft-card')).toHaveCount(0) // nothing new until asked
  await sheet.getByTestId('save-another').click()
  await expect(sheet.getByTestId('saved-list')).toContainText('Socken')
  await expect(sheet.getByTestId('item-type-clothes')).toHaveAttribute('aria-pressed', 'true')
  await closeAdd(page)
  await expect(page.getByTestId('item-row')).toHaveCount(2)

  const edit = (name: string) => page.getByTestId('item-row').filter({ hasText: name }).getByRole('button', { name: 'Artikel bearbeiten' }).click()
  await edit('Socken')
  await expect(sheet.getByLabel('Größe')).toHaveValue('42')
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await edit('Marmelade')
  await expect(sheet).toBeVisible()
  await expect(sheet.getByLabel('Größe')).toHaveCount(0)
  await page.keyboard.press('Escape')

  await edit('Socken')
  await expect(sheet.getByTestId('item-type-clothes')).toHaveAttribute('aria-pressed', 'true')
  await sheet.getByTestId('item-type-supplies').click()
  await expect(sheet.getByLabel('Größe')).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Speichern' }).last().click()
  await expect(sheet).toHaveCount(0)
  await page.reload()
  await edit('Socken')
  await expect(sheet.getByTestId('item-type-supplies')).toHaveAttribute('aria-pressed', 'true')
  await expect(sheet.getByTestId('opened')).toBeVisible()
})
