import { expect, test } from '@playwright/test'

// F21-03: on desktop the rail holds the print entry, so step 7 highlights it directly.
test.use({ viewport: { width: 1280, height: 800 } })

test('desktop highlights rail entries', async ({ page }) => {
  await page.goto('/more/account')
  await page.getByTestId('tour-replay').click()
  await expect(page.getByTestId('tour')).toHaveAttribute('data-step', 'nav-boxes')
  const ring = page.getByTestId('tour-highlight')
  await expect.poll(async () => (await ring.boundingBox())?.x ?? -1).toBeLessThan(240)
  await page.locator('[data-tour="nav-boxes"]:visible').click()
  await expect(page.getByTestId('tour')).toHaveAttribute('data-step', 'box-new')
})
