import { expect, test, type Locator } from '@playwright/test'
import { addItem, addPlace, addRoom } from './helpers'

// KK-UI-08: a name of 25 characters is read in full on the phone.
const whole = (name: Locator) => name.evaluate((element) => {
  const lineHeight = parseFloat(getComputedStyle(element).lineHeight)
  return element.scrollWidth <= element.clientWidth
    && element.scrollHeight <= element.clientHeight + 1
    && element.clientHeight <= lineHeight * 2 + 1
})

test('long names wrap to two lines and the section chips stay on the screen', async ({ page }) => {
  await addRoom(page, 'Namenskeller')
  await addPlace(page, 'shelf', 'Großes Vorratsregal hinten', 0, 0)
  const block = page.getByTestId('plan-block').filter({ hasText: 'Großes Vorratsregal hinten' }).getByTestId('plan-name')
  await expect(block).toBeVisible()
  // A block is as big as its cells: at most two lines, never wider than the block; the sheet has the full name.
  expect(await block.evaluate((element) => element.scrollWidth <= element.clientWidth
    && element.clientHeight <= parseFloat(getComputedStyle(element).lineHeight) * 2 + 1)).toBe(true)
  await page.getByTestId('plan-block').filter({ hasText: 'Großes Vorratsregal hinten' }).click()
  await expect(page.getByTestId('shelf-sheet').getByRole('heading', { name: 'Großes Vorratsregal hinten' })).toBeVisible()

  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('Weihnachtsdeko und Kerzen')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  await addItem(page, 'Passierte Tomaten mit Kraut', undefined, { type: 'pantry' })

  const row = page.getByTestId('item-row').filter({ hasText: 'Passierte Tomaten mit Kraut' })
  expect(await whole(row.getByTestId('item-name'))).toBe(true)
  const name = await row.getByTestId('item-name').boundingBox()
  const step = await row.getByRole('button', { name: 'Menge verringern' }).boundingBox()
  expect(step!.y).toBeGreaterThanOrEqual(name!.y + name!.height)

  await page.goto('/boxes')
  const card = page.getByTestId('box-name').filter({ hasText: 'Weihnachtsdeko und Kerzen' })
  await expect(card).toBeVisible()
  expect(await whole(card)).toBe(true)
  const chips = page.getByTestId('section-chips')
  expect(await chips.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
})
