import { expect, test } from '@playwright/test'

// F03-06: the household name is set in Einstellungen (admin).
test('the household is found in "Mehr" and its name is set there', async ({ page }) => {
  const before = (await page.request.get('/api/instance').then((r) => r.json())).household_name as string
  await page.goto('/more')
  await page.getByRole('link', { name: 'Einstellungen' }).click()
  await expect(page).toHaveURL(/\/more\/settings$/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Einstellungen')
  const field = page.getByLabel('Name des Haushalts')
  await expect(field).toHaveValue(before)
  try {
    await field.fill('Haus am See')
    await page.getByTestId('settings-save').click()
    await expect(page.getByTestId('settings-saved')).toBeVisible()
    await expect(page.getByTestId('topbar-household')).toHaveText('Haus am See')
    await page.goto('/more/users')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByLabel('Name des Haushalts')).toHaveCount(0)
  } finally {
    await page.request.put('/api/instance', { data: { household_name: before } })
  }
})

// F03-06: the same display and user name is shown once.
test('the account card shows a name once when display and user name are the same', async ({ page }) => {
  const me = await page.request.get('/api/me').then((r) => r.json())
  let display = me.username as string
  await page.route('**/api/me', (route) => route.request().method() === 'GET'
    ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...me, display_name: display }) })
    : route.fallback())
  await page.goto('/more/account')
  await expect(page.getByTestId('account-name')).toHaveText(me.username)
  await expect(page.getByTestId('account-username')).toHaveCount(0)

  display = 'Anderer Name'
  await page.reload()
  await expect(page.getByTestId('account-name')).toHaveText('Anderer Name')
  await expect(page.getByTestId('account-username')).toHaveText(me.username)
})
