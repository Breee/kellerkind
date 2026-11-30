import { expect, test, type Locator, type Page } from '@playwright/test'

async function addLocation(page: Page, name: string, childOf?: string, kind?: string) {
  if (childOf) {
    await page.locator('[data-testid="location-row"]').filter({ hasText: childOf })
      .getByRole('button', { name: 'Unterort hinzufügen' }).click()
  } else {
    await page.getByRole('button', { name: 'Ort hinzufügen', exact: true }).click()
  }
  await page.getByLabel('Name').fill(name)
  if (kind) await page.getByRole('button', { name: kind }).click()
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.locator('[data-testid="location-row"]').filter({ hasText: name })).toBeVisible()
}

async function cell(page: Page, column: number, row: number) {
  const box = (await page.getByTestId('plan-grid').boundingBox())!
  const size = box.width / 12
  return { x: box.x + (column + 0.5) * size, y: box.y + (row + 0.5) * size, size }
}

async function drag(page: Page, from: Locator, columns: number, rows: number) {
  const box = (await from.boundingBox())!
  const { size } = await cell(page, 0, 0)
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + columns * size / 2, y + rows * size / 2)
  await page.mouse.move(x + columns * size, y + rows * size)
  await page.mouse.up()
}

const block = (page: Page, name: string) => page.getByTestId('plan-block').filter({ hasText: name })

test('a room is planned from above, a shelf from the front, and a box is found from the plan', async ({ page, browser }) => {
  await page.goto('/more/locations')
  await addLocation(page, 'Plankeller')
  await addLocation(page, 'Planregal', 'Plankeller', 'Möbel / Regal')
  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('Plankiste')
  await page.locator('[data-testid="location-picker"]').click()
  await page.locator('[data-testid="location-option"]').filter({ hasText: 'Planregal' }).click()
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  const boxUrl = page.url()
  await expect(page.getByTestId('box-plan')).toHaveCount(0)

  await page.goto('/more')
  await page.getByRole('link', { name: 'Plan' }).click()
  await page.getByTestId('plan-link').filter({ hasText: 'Plankeller' }).click()
  await expect(page.getByTestId('plan-view')).toHaveText('Von oben')

  await page.getByTestId('plan-edit').click()
  await page.getByTestId('plan-chip').filter({ hasText: 'Planregal' }).click()
  let at = await cell(page, 1, 1)
  await page.mouse.click(at.x, at.y)
  await expect(block(page, 'Planregal')).toHaveAttribute('data-block', '1,1,2,2')
  await expect(block(page, 'Planregal')).toContainText('1')
  await expect(page.getByTestId('plan-chip')).toHaveCount(0)

  await drag(page, block(page, 'Planregal'), 3, 2)
  await expect(block(page, 'Planregal')).toHaveAttribute('data-block', '4,3,2,2')
  await drag(page, page.getByTestId('plan-handle'), 2, 1)
  await expect(block(page, 'Planregal')).toHaveAttribute('data-block', '4,3,4,3')
  await drag(page, block(page, 'Planregal'), 20, 0)
  await expect(block(page, 'Planregal')).toHaveAttribute('data-block', '8,3,4,3')

  const tools = page.getByTestId('plan-tools')
  await tools.getByRole('button', { name: 'Nach links' }).click()
  await tools.getByRole('button', { name: 'Schmaler' }).click()
  await tools.getByRole('button', { name: 'Höher' }).click()
  await expect(block(page, 'Planregal')).toHaveAttribute('data-block', '7,3,3,4')

  await page.getByLabel('Neuer Ort hier').fill('Plantruhe')
  await page.getByRole('button', { name: 'Hinzufügen' }).click()
  at = await cell(page, 8, 4)
  await page.mouse.click(at.x, at.y)
  await expect(block(page, 'Plantruhe')).toHaveCount(0)
  at = await cell(page, 7, 7)
  await page.mouse.click(at.x, at.y)
  await expect(block(page, 'Plantruhe')).toHaveAttribute('data-block', '7,7,2,2')
  await drag(page, block(page, 'Plantruhe'), 0, -2)
  await expect(block(page, 'Plantruhe')).toHaveAttribute('data-block', '7,7,2,2')
  await page.getByTestId('plan-tools').getByRole('button', { name: 'Vom Plan nehmen' }).click()
  await expect(block(page, 'Plantruhe')).toHaveCount(0)
  await expect(page.getByTestId('plan-chip').filter({ hasText: 'Plantruhe' })).toBeVisible()
  await page.getByTestId('plan-edit').click()

  await block(page, 'Planregal').click()
  await expect(page.getByTestId('plan-box')).toHaveText(/Plankiste/)
  await page.getByTestId('plan-open').click()
  await expect(page.getByTestId('plan-view')).toHaveText('Von vorn')
  await expect(page.getByRole('heading', { name: 'Planregal' })).toBeVisible()

  await page.goto(boxUrl)
  await page.getByTestId('box-plan').click()
  await expect(page.getByTestId('plan-view')).toHaveText('Von oben')
  await expect(block(page, 'Planregal')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('plan-box').click()
  await expect(page).toHaveURL(boxUrl)

  await page.goto(boxUrl)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  await page.context().setOffline(true)
  await page.getByTestId('box-plan').click()
  await page.getByTestId('plan-edit').click()
  await block(page, 'Planregal').click()
  await page.getByTestId('plan-tools').getByRole('button', { name: 'Nach oben' }).click()
  await expect(block(page, 'Planregal')).toHaveAttribute('data-block', '7,2,3,4')
  await page.context().setOffline(false)

  const other = await browser.newContext({ storageState: 'e2e/.storage.json', viewport: { width: 390, height: 844 } })
  const second = await other.newPage()
  await expect(async () => {
    await second.goto(boxUrl)
    await second.getByTestId('box-plan').click({ timeout: 5000 })
    await expect(block(second, 'Planregal')).toHaveAttribute('data-block', '7,2,3,4', { timeout: 5000 })
  }).toPass()
  await other.close()
})

test('a location moved to another parent is taken off the plan', async ({ page }) => {
  await page.goto('/more/locations')
  await addLocation(page, 'Altraum')
  await addLocation(page, 'Neuraum')
  await addLocation(page, 'Wanderregal', 'Altraum')
  await page.goto('/plan')
  await page.getByTestId('plan-link').filter({ hasText: 'Altraum' }).click()
  await page.getByTestId('plan-edit').click()
  await page.getByTestId('plan-chip').filter({ hasText: 'Wanderregal' }).click()
  const at = await cell(page, 3, 3)
  await page.mouse.click(at.x, at.y)
  await expect(block(page, 'Wanderregal')).toHaveAttribute('data-block', '3,3,2,2')
  await page.goto('/more/locations')
  await page.locator('[data-testid="location-row"]').filter({ hasText: 'Wanderregal' }).getByRole('button', { name: 'Bearbeiten' }).click()
  await page.getByRole('combobox').filter({ has: page.getByRole('option', { name: 'Neuraum' }) }).selectOption({ label: 'Neuraum' })
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('button', { name: 'Speichern' })).toHaveCount(0)
  await page.goto('/plan')
  await page.getByTestId('plan-link').filter({ hasText: 'Neuraum' }).click()
  await expect(block(page, 'Wanderregal')).toHaveCount(0)
  await page.getByTestId('plan-edit').click()
  await expect(page.getByTestId('plan-chip').filter({ hasText: 'Wanderregal' })).toBeVisible()
})
