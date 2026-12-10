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
  await page.getByTestId('item-move').selectOption('Schublade')
  await expect(groupOf(page, 'Schublade')).toContainText('Erbsen')
  await expect(groupOf(page, 'Fach 1')).not.toContainText('Erbsen')
})
