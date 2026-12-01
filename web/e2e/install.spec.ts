import { expect, test, type Page } from '@playwright/test'

// F01-08: the top bar offers to install the app while it is not installed.
async function open(page: Page) {
  await page.route('**/api/me', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ authenticated: true, id: 'u1', displayName: 'Test User', role: 'member', locale: 'de', householdName: 'Test Home' }),
  }))
  await page.goto('/scan')
  await expect(page.locator('header').getByAltText('Kellerkind')).toBeVisible()
}

const button = (page: Page) => page.locator('header [data-testid="install-button"]')

test('with an install offer the button opens the browser dialog', async ({ page }) => {
  await open(page)
  await page.evaluate(() => {
    const offer = Object.assign(new Event('beforeinstallprompt'), {
      prompt: async () => { document.body.dataset.prompted = 'yes' },
    })
    window.dispatchEvent(offer)
  })
  await button(page).click()
  await expect(page.locator('body')).toHaveAttribute('data-prompted', 'yes')
  await expect(page.locator('[data-testid="install-sheet"]')).toHaveCount(0)
})

test('without an offer the button shows the browser menu steps', async ({ page }) => {
  await open(page)
  await button(page).click()
  await expect(page.locator('[data-testid="install-sheet"]')).toContainText('Zum Home-Bildschirm hinzufügen')
})

test('without https the button says that install needs https', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'isSecureContext', { value: false }))
  await open(page)
  await button(page).click()
  await expect(page.locator('[data-testid="install-sheet"]')).toContainText('https://')
})

test.describe('iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' })

  test('the button shows the Safari steps', async ({ page }) => {
    await open(page)
    await button(page).click()
    await expect(page.locator('[data-testid="install-sheet"]')).toContainText('Tippe in Safari unten auf „Teilen“')
  })
})

test('the button is gone once the app is installed', async ({ page }) => {
  await open(page)
  await expect(button(page)).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
  await expect(button(page)).toHaveCount(0)
})

test('an installed app has no button', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await open(page)
  await expect(button(page)).toHaveCount(0)
})
