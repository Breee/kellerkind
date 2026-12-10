import { expect, test, type Page } from './test'
import { addItem, addPlace, addRoom, openAdd, openEdit, drillTo } from './helpers'

const MIN = 44

// KK-UI-01: every control has a hit area of at least 44 x 44 px on a phone.
// Blocks and box chips on a plan are as wide as their cells; a chip is 44 px
// high, and the compartment is the tap target, so both are left out.
async function small(page: Page): Promise<string[]> {
  return page.evaluate((min) => {
    const skip = '[data-testid="plan-block"], [data-testid="plan-block"] *, [data-testid="shelf-box"], [data-testid="shelf-cell"], [data-testid="plan-handle"], [data-testid="plan-pick-block"], [data-testid="plan-pick-block"] *'
    const found: string[] = []
    for (const element of document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [role="button"]')) {
      if (element.matches(skip)) continue
      const dialog = [...document.querySelectorAll('dialog[open]')].pop()
      if (dialog && !dialog.contains(element)) continue
      const style = getComputedStyle(element)
      if (style.visibility === 'hidden' || style.display === 'none' || style.pointerEvents === 'none') continue
      let box = element.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) continue
      if (element instanceof HTMLInputElement && ['checkbox', 'radio', 'file'].includes(element.type)) {
        const label = element.closest('label')
        if (label) box = label.getBoundingClientRect()
      }
      const after = getComputedStyle(element, '::after')
      const grow = after.content !== 'none' && after.position === 'absolute' ? Math.max(0, -parseFloat(after.inset || after.top || '0')) : 0
      if (box.width + 2 * grow < min - 0.5 || box.height + 2 * grow < min - 0.5) {
        found.push(`${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') || element.textContent || element.getAttribute('name') || '').trim().slice(0, 40)}" ${Math.round(box.width)}x${Math.round(box.height)}`)
      }
    }
    return found
  }, MIN)
}

test('every control on the main phone screens is at least 44 px', async ({ page, browser }) => {
  const report: Record<string, string[]> = {}
  const check = async (name: string, on: Page = page) => {
    const found = await small(on)
    if (found.length) report[name] = found
    if (process.env.TARGETS_SHOTS) await on.screenshot({ path: `${process.env.TARGETS_SHOTS}/${name.replace(/\W+/g, '-')}.png` })
  }

  await addRoom(page, 'Tippkeller')
  await addPlace(page, 'shelf', 'Tippregal', 0, 0)
  await check('room plan, edit')
  await page.getByTestId('plan-block').filter({ hasText: 'Tippregal' }).click()
  await expect(page.getByTestId('shelf-sheet')).toBeVisible()
  await check('shelf sheet, edit')
  await page.getByTestId('shelf-sheet').getByTestId('shelf-apply').click()
  await page.getByTestId('shelf-sheet').getByRole('button', { name: 'Schließen', exact: true }).click()
  await page.getByTestId('plan-room-open').click()
  await expect(page.getByTestId('plan-room')).toBeVisible()
  await check('room settings sheet')
  await page.getByTestId('plan-room').getByRole('button', { name: 'Schließen', exact: true }).click()
  await page.getByTestId('plan-edit').click()
  await check('room plan')
  await page.getByTestId('plan-block').first().click()
  await expect(page.getByTestId('shelf-sheet')).toBeVisible()
  await check('shelf sheet')
  await page.getByTestId('shelf-sheet').getByRole('button', { name: 'Schließen', exact: true }).click()
  await page.goto('/plan')
  await expect(page.getByTestId('plan-link').first()).toBeVisible()
  await check('places')

  await page.goto('/boxes')
  await page.getByRole('button', { name: 'Neue Box' }).click()
  await page.getByLabel('Name (optional)').fill('Tippkiste')
  await check('box form')
  await page.getByTestId('location-picker').click()
  await expect(page.getByTestId('location-option').first()).toBeVisible()
  await check('location sheet')
  await drillTo(page, 'Zuhause', 'Tippkeller', 'Tippregal')
  await expect(page.getByTestId('shelf-pick')).toBeVisible()
  await check('location sheet, shelf')
  await page.getByTestId('shelf-cell').first().click()
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page).toHaveURL(/\/boxes\/[0-9A-Z]{26}/)
  await addItem(page, 'Tippartikel', undefined, { type: 'pantry' })
  await check('box page')
  const boxUrl = page.url()
  const edit = await openEdit(page, 'Tippartikel')
  await check('item edit sheet')
  await edit.getByRole('button', { name: 'Schließen', exact: true }).click()
  await page.getByTestId('select-mode').click()
  await page.getByTestId('item-select').check()
  await check('select mode')
  await page.getByTestId('selection-delete').click()
  await expect(page.getByTestId('item-delete')).toBeVisible()
  await check('item delete sheet')
  await page.getByTestId('item-delete').getByRole('button', { name: 'Schließen', exact: true }).click()
  await page.getByTestId('select-mode').click()
  await page.getByRole('button', { name: 'Box löschen' }).click()
  await expect(page.getByTestId('confirm')).toBeVisible()
  await check('confirm')
  await page.getByTestId('confirm').getByRole('button', { name: 'Schließen', exact: true }).click()
  await openAdd(page, { type: 'pantry' })
  await check('add sheet')
  await page.getByRole('button', { name: 'Schließen', exact: true }).click()

  for (const [name, path, ready] of [
    ['boxes', '/boxes', 'box-grid'], ['scan', '/scan', 'scan-start'], ['search', '/search', ''], ['expiry', '/expiry', ''],
    ['print', '/print', ''], ['more', '/more', ''], ['users', '/more/users', ''], ['account', '/more/account', ''], ['settings', '/more/settings', ''],
  ] as const) {
    await page.goto(path)
    if (ready) await expect(page.getByTestId(ready)).toBeVisible()
    else await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    if (name === 'search') {
      await page.getByTestId('search-input').fill('Tipp')
      await expect(page.getByText('Tippartikel').first()).toBeVisible()
    }
    await check(name)
    if (name === 'settings') {
      await page.getByTestId('section-more').first().click()
      await expect(page.getByTestId('section-menu')).toBeVisible()
      await check('section menu')
    }
    // KK-UI-08: the user switch says its state in a visible word.
    if (name === 'users') await expect(page.getByTestId('user-state').first()).toHaveText('aktiv')
  }
  await page.goto(`${boxUrl}/print`)
  await expect(page.getByTestId('single-print-button')).toBeVisible()
  await check('box print')
  await page.goto('/b/NICHT-DA-999')
  await expect(page.getByText('Kein Kellerkind-Etikett')).toBeVisible()
  await check('unknown code')
  await page.goto('/gibt-es-nicht')
  await expect(page.getByText('404', { exact: true })).toBeVisible()
  await check('not found')

  const guest = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } })
  const login = await guest.newPage()
  await login.goto('/login')
  await expect(login.locator('input[type="password"]')).toBeVisible()
  await check('login', login)
  await guest.close()

  expect(report, JSON.stringify(report, null, 1)).toEqual({})
})
