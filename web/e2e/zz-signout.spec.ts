import { test, expect } from './test'

// Last on purpose: signing out revokes the shared session in e2e/.storage.json,
// so it must not run before the tests that reuse that session.
test('desktop rail ends with a sign-out button that returns to /login (#71)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/boxes')
  const logout = page.getByTestId('logout')
  await expect(logout).toBeVisible()
  await logout.click()
  await expect(page).toHaveURL(/\/login/)
})
