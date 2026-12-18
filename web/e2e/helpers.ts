import { expect, type Locator, type Page } from '@playwright/test'

export type AddOptions = { type?: string; manual?: boolean }

// Opens the add sheet of the box on screen: picks the item type when the box
// asks for it and switches to typing unless the scanner is wanted.
export async function openAdd(page: Page, { type = 'pantry', manual = true }: AddOptions = {}): Promise<Locator> {
  await page.getByRole('button', { name: 'Artikel hinzufügen', exact: true }).click()
  const sheet = page.getByTestId('item-sheet')
  await expect(sheet).toBeVisible()
  const tile = sheet.getByTestId(`type-${type}`)
  if (await tile.isVisible()) await tile.click()
  await expect(sheet.getByTestId('draft-card')).toBeVisible()
  const typing = sheet.getByTestId('add-mode-manual')
  if (manual && (await typing.count())) await typing.click()
  return sheet
}

export async function closeAdd(page: Page): Promise<void> {
  await page.getByTestId('item-sheet').getByRole('button', { name: 'Schließen', exact: true }).click()
  await expect(page.getByTestId('item-sheet')).toHaveCount(0)
}

export async function addItem(page: Page, name: string, fill?: (sheet: Locator) => Promise<void>, options?: AddOptions): Promise<Locator> {
  const sheet = await openAdd(page, options)
  await sheet.getByLabel('Name', { exact: true }).fill(name)
  if (fill) await fill(sheet)
  await closeAdd(page)
  const row = page.getByTestId('item-row').filter({ hasText: name })
  await expect(row).toBeVisible()
  return row
}

export async function openEdit(page: Page, name: string): Promise<Locator> {
  await page.getByTestId('item-row').filter({ hasText: name }).getByRole('button', { name: 'Artikel bearbeiten' }).click()
  const sheet = page.getByTestId('item-sheet')
  await expect(sheet.getByTestId('barcode-input')).toBeVisible()
  return sheet
}

// Adds a room on the places screen; it opens on its plan in edit mode.
export async function addRoom(page: Page, name: string): Promise<void> {
  await page.goto('/plan')
  const form = page.getByTestId('room-add').first()
  await form.getByRole('textbox').fill(name)
  await form.getByRole('button', { name: 'Raum hinzufügen' }).click()
  await expect(page).toHaveURL(/\/plan\/[0-9A-Z]{26}/)
  await expect(page.getByTestId('plan-palette')).toBeVisible()
}

// On a room plan in edit mode: taps a kind in the palette, then a cell, names the new place in its sheet.
export async function addPlace(page: Page, kind: 'shelf' | 'cabinet' | 'freezer' | 'stack', name: string, column: number, row: number): Promise<void> {
  await page.getByTestId(`palette-${kind}`).click()
  const grid = page.getByTestId('plan-grid')
  await grid.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const box = (await grid.boundingBox())!
  const size = box.width / Number((await grid.getAttribute('data-grid'))!.split(',')[0])
  const pressed = page.locator('[data-testid="plan-block"][aria-pressed="true"]')
  const before = (await pressed.count()) ? await pressed.first().getAttribute('data-id') : null
  await page.mouse.click(box.x + (column + 0.5) * size, box.y + (row + 0.5) * size)
  await expect.poll(async () => ((await pressed.count()) === 1 ? pressed.getAttribute('data-id') : before)).not.toBe(before)
  await pressed.click()
  await page.getByTestId('plan-rename').fill(name)
  await page.getByTestId('plan-rename').press('Enter')
  await page.getByRole('dialog').getByRole('button', { name: 'Schließen', exact: true }).click()
  await expect(page.getByTestId('block-sheet')).toHaveCount(0)
  await expect(page.getByTestId('plan-block').filter({ hasText: name })).toBeVisible()
}

// F07-04: walks the step-by-step location sheet from the top, tapping each
// place by name in a list row, chip or plan block. Opens the sheet if needed.
export async function drillTo(page: Page, ...names: string[]): Promise<void> {
  const sheet = page.getByTestId('location-sheet')
  if (!(await sheet.isVisible())) await page.getByTestId('location-picker').click()
  await expect(sheet).toBeVisible()
  while (await sheet.getByTestId('picker-back').isVisible()) await sheet.getByTestId('picker-back').click()
  for (const name of names) {
    await sheet.getByTestId('location-option').or(sheet.getByTestId('plan-pick-block'))
      .filter({ hasText: name }).first().click()
  }
}
