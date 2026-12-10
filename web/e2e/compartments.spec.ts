import { expect, test, type Page } from './test'
import { addItem, openEdit } from './helpers'

// A freezer section (item type freezer), so the box is a freezer (F22-02).
// A compartment's group, found by its heading (the move menus also list the names).
function groupOf(page: Page, name: string) {
  return page.getByTestId('compartment-group').filter({ has: page.locator('summary', { hasText: name }) })
}


async function createFreezerBox(page: Page, name: string) {
  const section = `Truhe ${name}`
  await page.goto('/more/settings')
  await page.getByRole('button', { name: 'Kategorie hinzufügen' }).click()
  await page.getByLabel('Name', { exact: true }).fill(section)
  await page.getByTestId('section-type').selectOption('freezer')
  await page.getByRole('button', { name: 'Speichern' }).last().click()
  await expect(page.getByTestId('section-row').filter({ hasText: section })).toBeVisible()
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill(name)
  await page.getByLabel('Kategorie').selectOption({ label: section })
  await page.getByTestId('compartment-add').click()
  await page.getByTestId('compartment-input').nth(0).fill('Fach 1')
  await page.getByTestId('compartment-add').click()
  await page.getByTestId('compartment-input').nth(1).fill('Schublade')
  await page.getByRole('button', { name: 'Speichern' }).last().click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
}

test('a box names its compartments and an item says which one it is in', async ({ page }) => {
  await createFreezerBox(page, 'Eisfach')
  await addItem(page, 'Erbsen')
  const sheet = await openEdit(page, 'Erbsen')
  await sheet.getByTestId('item-compartment').selectOption('Schublade')
  await sheet.getByRole('button', { name: 'Speichern' }).last().click()
  await expect(page.getByTestId('item-row').filter({ hasText: 'Erbsen' })).toContainText('Schublade')
})

test('an empty compartment has its own add button; the article form has a compartment select', async ({ page }) => {
  await createFreezerBox(page, 'Truhe2')
  // Groups start open, so the empty group's add button is already visible.
  await expect(groupOf(page, 'Schublade')).toBeVisible()
  await groupOf(page, 'Schublade').getByTestId('compartment-add-item').click()
  const sheet = page.getByTestId('item-sheet')
  await expect(sheet.getByTestId('add-compartment')).toHaveValue('Schublade')
  await sheet.getByTestId('add-mode-manual').click()
  await sheet.getByLabel('Name', { exact: true }).fill('Fischstäbchen')
  await sheet.getByRole('button', { name: 'Schließen', exact: true }).click()
  await expect(groupOf(page, 'Schublade')).toContainText('Fischstäbchen')
})

test('an item moves between compartments by the move menu', async ({ page }) => {
  await createFreezerBox(page, 'Truhe3')
  await page.getByRole('button', { name: 'Artikel hinzufügen', exact: true }).click()
  const sheet = page.getByTestId('item-sheet')
  await sheet.getByTestId('add-mode-manual').click()
  await sheet.getByLabel('Name', { exact: true }).fill('Erbsen')
  await sheet.getByTestId('add-compartment').selectOption('Fach 1')
  await sheet.getByRole('button', { name: 'Schließen', exact: true }).click()
  await expect(groupOf(page, 'Fach 1')).toContainText('Erbsen')
  await page.getByTestId('select-mode').click()
  await groupOf(page, 'Fach 1').getByTestId('item-select').check()
  await page.getByTestId('selection-move').selectOption('Schublade')
  await expect(groupOf(page, 'Schublade')).toContainText('Erbsen')
  await expect(groupOf(page, 'Fach 1')).not.toContainText('Erbsen')
})

// F22-08: pick several items and move them in one go.
test('multiselect moves several items into a compartment at once', async ({ page }) => {
  await createFreezerBox(page, 'Sammelfach')
  await addItem(page, 'Erbsen')
  await addItem(page, 'Spinat')
  const rows = page.getByTestId('item-row')
  await page.getByTestId('select-mode').click()
  await rows.filter({ hasText: 'Erbsen' }).getByTestId('item-select').check()
  await rows.filter({ hasText: 'Spinat' }).getByTestId('item-select').check()
  await expect(page.getByTestId('selection-count')).toHaveText('2 ausgewählt')
  await page.getByTestId('selection-move').selectOption('Fach 1')
  await expect(page.getByTestId('selection-count')).toHaveText('0 ausgewählt')
  const group = groupOf(page, 'Fach 1')
  await expect(group.getByTestId('item-row')).toHaveCount(2)
})

// F22-07: the grip moves an item by touch, where HTML5 drag events never fire.
test('the grip drags an item into another compartment by touch', async ({ page }) => {
  await createFreezerBox(page, 'Griff')
  await addItem(page, 'Erbsen')
  await page.getByTestId('select-mode').click()
  const grip = page.getByTestId('item-row').filter({ hasText: 'Erbsen' }).getByTestId('item-grip')
  const target = groupOf(page, 'Schublade').locator('summary')
  const from = (await grip.boundingBox())!
  const to = (await target.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await grip.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: from.x + 5, clientY: from.y + 5 })
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2)
  await grip.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: to.x + to.width / 2, clientY: to.y + to.height / 2 })
  await expect(groupOf(page, 'Schublade').getByTestId('item-row')).toHaveCount(1)
})
