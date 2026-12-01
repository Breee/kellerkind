import { expect, test, type Page } from '@playwright/test'

// KK-UI-01: the top bar shows the brand once and is at most 56 px high on the phone.
async function open(page: Page, household: string) {
  await page.route('**/api/instance', (route) => route.request().method() === 'GET'
    ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ household_name: household, default_locale: 'de', sync_cut: 0 }) })
    : route.fallback())
  await page.goto('/boxes')
  await expect(page.getByTestId('topbar').getByAltText('Kellerkind')).toBeVisible()
}

const height = (page: Page) => page.getByTestId('topbar').evaluate((bar) => bar.getBoundingClientRect().height)

test('a household called Kellerkind is not written under the logo', async ({ page }) => {
  await open(page, 'Kellerkind')
  await expect(page.getByTestId('topbar-household')).toHaveCount(0)
  await expect(page.getByTestId('topbar')).not.toContainText(/kellerkind/i)
  expect(await height(page)).toBeLessThanOrEqual(56)
})

test('another household name stands under the logo, in the same height', async ({ page }) => {
  await open(page, 'Familie Sonnenschein vom Hinterhof')
  await expect(page.getByTestId('topbar-household')).toHaveText('Familie Sonnenschein vom Hinterhof')
  expect(await height(page)).toBeLessThanOrEqual(56)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
