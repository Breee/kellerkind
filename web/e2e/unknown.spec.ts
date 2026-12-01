import { expect, test } from '@playwright/test'

// F10-04: a code that is not a label says why and offers the next steps.
test('an unknown code says why and offers scan, type and search', async ({ page }) => {
  await page.goto('/b/NICHT-DA-999')
  const card = page.getByTestId('unknown-code')
  await expect(card).toContainText('Kein Kellerkind-Etikett')
  await expect(card).toContainText('NICHT-DA-999')
  await expect(page.getByTestId('unknown-why')).toContainText('gehört zu keiner Box')

  await page.getByTestId('unknown-type').click()
  const field = page.getByTestId('unknown-manual').getByLabel('Code eingeben')
  await expect(field).toBeFocused()
  await field.fill('ab')
  await field.press('Enter')
  await expect(page.getByTestId('unknown-manual').getByRole('alert')).not.toBeEmpty()
  await expect(page).toHaveURL(/\/b\/NICHT-DA-999$/)
  await field.fill('auch-nicht-123')
  await field.press('Enter')
  await expect(page).toHaveURL(/\/b\/AUCH-NICHT-123$/)
  await expect(page.getByTestId('unknown-code')).toContainText('AUCH-NICHT-123')

  await page.getByTestId('unknown-search').click()
  await expect(page).toHaveURL(/\/search$/)
  await page.goBack()
  await page.getByTestId('unknown-scan').click()
  await expect(page).toHaveURL(/\/scan$/)
})

test('an unknown code without network says that the device does not have it', async ({ page, context }) => {
  await page.goto('/b/NICHT-DA-999')
  await expect(page.getByTestId('unknown-code')).toBeVisible()
  await context.setOffline(true)
  await expect(page.getByTestId('unknown-code')).toContainText('Ohne Netz')
  await expect(page.getByTestId('unknown-why')).toContainText('sobald du Netz hast')
  for (const id of ['unknown-scan', 'unknown-type', 'unknown-search']) await expect(page.getByTestId(id)).toBeVisible()
})
