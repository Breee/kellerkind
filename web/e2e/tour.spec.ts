import { expect, test, type Page } from '@playwright/test'
import { addItem } from './helpers'

// F21: the tour highlights each control, advances on the action, and is replayable.
const step = (page: Page, id: string) => expect(page.getByTestId('tour')).toHaveAttribute('data-step', id)

async function highlighted(page: Page, anchor: string) {
  // The ring follows the control while it scrolls into view.
  await expect.poll(async () => {
    const ring = await page.getByTestId('tour-highlight').boundingBox()
    const target = await page.locator(`[data-tour="${anchor}"]:visible`).first().boundingBox()
    if (!ring || !target) return false
    return Math.abs(ring.x + 6 - target.x) < 2 && Math.abs(ring.y + 6 - target.y) < 2
  }).toBe(true)
}

test('the tour walks box, item, label, search and print, advancing on each action', async ({ page }) => {
  await page.goto('/scan')
  await step(page, 'nav-boxes')
  await highlighted(page, 'nav-boxes')
  await page.locator('[data-tour="nav-boxes"]:visible').click()

  await step(page, 'box-new')
  await highlighted(page, 'box-new')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  const sheet = page.locator('dialog[open]')
  await sheet.getByLabel('Name').fill('Tour-Box')
  await sheet.getByRole('button', { name: 'Speichern' }).click()

  await step(page, 'item-add')
  await highlighted(page, 'item-add')
  await addItem(page, 'Tour-Reis')

  await step(page, 'box-print')
  await highlighted(page, 'box-print')
  await page.getByTestId('tour-back').click()
  await step(page, 'item-add') // back does not bounce forward
  await page.getByTestId('tour-next').click()
  await page.getByTestId('tour-next').click()

  await step(page, 'nav-search')
  await page.locator('[data-tour="nav-search"]:visible').click()
  await step(page, 'search-input')
  await highlighted(page, 'search-input')
  await page.getByTestId('tour-next').click()

  await step(page, 'nav-print')
  await highlighted(page, 'nav-more') // mobile: through "Mehr"
  await page.locator('[data-tour="nav-more"]:visible').click()
  await highlighted(page, 'more-print')
  await page.locator('[data-tour="more-print"]').click()

  await step(page, 'print-controls')
  await page.getByTestId('tour-next').click()
  await expect(page.getByTestId('tour')).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('tour')).toHaveCount(0)
})

test('skip ends the tour and Konto replays it', async ({ page }) => {
  await page.goto('/scan')
  await page.getByTestId('tour-skip').click()
  await expect(page.getByTestId('tour')).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('tour')).toHaveCount(0)

  await page.goto('/more/account')
  await page.getByTestId('tour-replay').click()
  await expect(page.getByRole('status')).toContainText('Der Rundgang startet auf der Übersicht.')
  await step(page, 'nav-boxes')
})
