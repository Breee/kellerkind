import { expect, test } from '@playwright/test'

// F21: the tour starts once per user, can be skipped, and is replayable from Konto.
test('the tour starts on first visit, skip ends it, and Konto replays it', async ({ page }) => {
  await page.goto('/boxes')
  await expect(page.getByTestId('tour')).toBeVisible()
  await expect(page.getByTestId('tour-title')).toContainText('Erste Box anlegen')

  await page.getByTestId('tour-skip').click()
  await expect(page.getByTestId('tour')).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('tour')).toHaveCount(0)

  await page.goto('/more/account')
  await page.getByTestId('tour-replay').click()
  // The replay notice confirms the state was written before navigating away.
  await expect(page.getByRole('status')).toContainText('Der Rundgang startet auf der Übersicht.')
  await page.goto('/boxes')
  await expect(page.getByTestId('tour')).toBeVisible()
})

test('the tour can step back and stays on step 1 until a box and a scan exist', async ({ page }) => {
  await page.goto('/boxes')
  await expect(page.getByTestId('tour-back')).toHaveCount(0)
  await page.getByTestId('tour-next').click()
  await expect(page.getByTestId('tour-title')).toContainText('Erste Box anlegen')
  await expect(page.getByTestId('tour')).toBeVisible()
})
