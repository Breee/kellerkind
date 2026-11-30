import { expect, test } from '@playwright/test'
import { addItem } from './helpers'

const PASSWORD = 'smoke-password-12345'

test('compose stack: setup, login, box, scan route, offline edit, sync', async ({ page, context, browser }) => {
  const setup = process.env.SMOKE_SETUP_URL
  expect(setup, 'SMOKE_SETUP_URL').toBeTruthy()
  const health = await (await page.request.get('/api/health')).json()
  expect(health.ok).toBe(true)

  await page.goto(setup!)
  await page.locator('#password').fill(PASSWORD)
  await page.locator('#repeat').fill(PASSWORD)
  await page.getByRole('button', { name: 'Passwort speichern' }).click()
  await expect(page).toHaveURL(/\/scan$/)
  await expect(page.getByTestId('scan-start')).toBeVisible()

  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('Smoke')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  const box = new URL(page.url()).pathname

  await context.setOffline(true)
  await addItem(page, 'Offline Brot')
  await context.setOffline(false)

  const second = await browser.newContext()
  const page2 = await second.newPage()
  await page2.goto('/login')
  const toggle = page2.getByRole('button', { name: 'Mit Passwort anmelden', exact: true })
  await expect(page2.getByAltText('Kellerkind')).toBeVisible()
  if (await toggle.count()) await toggle.click()
  await page2.locator('#username').fill('smoke')
  await page2.locator('#password').fill(PASSWORD)
  await page2.getByRole('button', { name: 'Anmelden', exact: true }).click()
  await page2.getByRole('button', { name: 'Später', exact: true }).click()
  await expect(page2).toHaveURL(/\/scan$/)
  await page2.goto(box)
  await expect(page2.getByTestId('item-row').filter({ hasText: 'Offline Brot' })).toBeVisible({ timeout: 30_000 })
  await second.close()
})
