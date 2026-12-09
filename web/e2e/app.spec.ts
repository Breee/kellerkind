import { expect, test } from './test'

const me: { authenticated: boolean; id: string; displayName: string; role: string; locale: string; householdName: string } = {
  authenticated: true,
  id: 'u1',
  displayName: 'Test User',
  role: 'member',
  locale: 'de',
  householdName: 'Test Home',
}

let offline = false

test.beforeEach(async ({ page }) => {
  offline = false
  me.role = 'member'
  await page.route('**/api/me', async (route) => {
    if (offline) await route.abort('internetdisconnected')
    else await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(me) })
  })
  await page.route('**/api/me/locale', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })
})

test('a. shell renders and the four tabs switch', async ({ page }) => {
  await page.goto('/scan')
  await expect(page.locator('header').getByAltText('Kellerkind')).toBeVisible()
  await expect(page.getByRole('heading', { name: /Scannen/ })).toBeVisible()

  const nav = page.locator('[data-testid="bottom-nav"]')
  for (const [label, path] of [
    ['Boxen', /\/boxes$/],
    ['Suche', /\/search$/],
    ['Mehr', /\/more$/],
    ['Scannen', /\/scan$/],
  ] as const) {
    await nav.getByRole('link', { name: label }).click()
    await expect(page).toHaveURL(path)
  }
})

test('b. no request leaves the origin', async ({ page, baseURL }) => {
  const external: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (url.startsWith(baseURL!) || url.startsWith('data:') || url.startsWith('blob:')) return
    external.push(url)
  })
  await page.goto('/scan')
  await page.locator('[data-testid="bottom-nav"]').getByRole('link', { name: 'Mehr' }).click()
  await expect(page).toHaveURL(/\/more$/)
  expect(external).toEqual([])
})

test('c. service worker controls the shell and offline reload works', async ({ page }) => {
  await page.goto('/scan')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)

  offline = true
  await page.context().setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: /Scannen/ })).toBeVisible()
  await expect(page.locator('[data-testid="bottom-nav"]')).toBeVisible()
})

test('d. language switch changes visible chrome strings', async ({ page }) => {
  await page.goto('/more/account')
  await page.getByRole('button', { name: 'English' }).click()
  const nav = page.locator('[data-testid="bottom-nav"]')
  await expect(nav.getByRole('link', { name: 'More' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Scan' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true')
})

test('e. admin-only entries are hidden from a member and shown to an admin', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/more')
  await expect(page.getByRole('link', { name: 'Konto & Sicherheit' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Benutzer' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Einstellungen' })).toBeVisible()

  await page.setViewportSize({ width: 1024, height: 800 })
  const rail = page.locator('[data-testid="left-rail"]')
  await expect(rail.getByRole('link', { name: 'Benutzer' })).toHaveCount(0)
  await expect(rail.getByRole('link', { name: 'Einstellungen' })).toBeVisible()

  me.role = 'admin'
  await page.reload()
  await expect(page.locator('main').getByRole('link', { name: 'Benutzer' })).toBeVisible()
  await expect(page.locator('[data-testid="left-rail"]').getByRole('link', { name: 'Benutzer' })).toBeVisible()
})

test('e. unknown path shows 404 with a link to Scan', async ({ page }) => {
  await page.goto('/does-not-exist')
  await expect(page.getByText('404', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Zurück zum Scannen' })).toHaveAttribute('href', '/scan')
})

test('f. bottom nav on phone, left rail on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/scan')
  await expect(page.locator('[data-testid="bottom-nav"]')).toBeVisible()
  await expect(page.locator('[data-testid="left-rail"]')).toBeHidden()

  await page.setViewportSize({ width: 1024, height: 800 })
  await expect(page.locator('[data-testid="bottom-nav"]')).toBeHidden()
  await expect(page.locator('[data-testid="left-rail"]')).toBeVisible()
})

test('g. signed-out users only see login', async ({ page }) => {
  await page.context().clearCookies()
  await page.unrouteAll()
  await page.route('**/api/me', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'unauthorized', message: 'Not signed in.' }),
    }),
  )
  await page.goto('/scan')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.locator('[data-testid="bottom-nav"]')).toHaveCount(0)
})

test('h. signed-in users hitting /login go to /scan', async ({ page }) => {
  await page.goto('/login')
  await expect(page).toHaveURL(/\/scan$/)
})

test('desktop uses the width: box grid has four columns or more, chips wrap', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/boxes')
  const grid = page.getByTestId('box-grid')
  await expect(grid).toBeVisible()
  const columns = await grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length)
  expect(columns).toBeGreaterThanOrEqual(4)
  expect(await grid.evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(900)
  const chips = page.getByTestId('section-chips')
  expect(await chips.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('the manifest is the built one: scan start, dark theme, scan-mark icons', async ({ request }) => {
  const response = await request.get('/manifest.webmanifest')
  expect(response.headers()['cache-control']).toBe('no-cache')
  const manifest = await response.json()
  expect(manifest).toMatchObject({ name: 'Kellerkind', start_url: '/scan', display: 'standalone', theme_color: '#0B0C0E' })
  expect(manifest.icons.map((icon: { src: string; purpose?: string }) => `${icon.src} ${icon.purpose ?? ''}`.trim())).toEqual([
    '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png maskable',
  ])
  for (const path of ['/favicon.svg', '/favicon.ico', '/favicon-32.png', '/icons/apple-touch-icon.png']) expect((await request.get(path)).ok()).toBe(true)
})

test('desktop rail ends with a sign-out button that returns to /login (#71)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/boxes')
  const logout = page.getByTestId('logout')
  await expect(logout).toBeVisible()
  await logout.click()
  await expect(page).toHaveURL(/\/login/)
})
