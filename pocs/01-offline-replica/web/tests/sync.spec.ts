import { expect, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test'

type ServerState = {
  server_seq: number
  row_count: number
  seen_count: number
  sw_suffix: string
  current: Array<{ entity_id: string; data: { name?: string }; server_seq: number }>
  rows: Array<{
    entity: string
    entity_id: string
    data: { name?: string }
    server_seq: number
    updated_at: string
    deleted: boolean
  }>
}

let context: BrowserContext
let page: Page
let api: APIRequestContext
let seedId = ''

const state = async (): Promise<ServerState> => (await api.get('/api/debug/state')).json()

test.describe.serial('offline replica PoC', () => {
  test.beforeAll(async ({ browser, playwright }) => {
    context = await browser.newContext({ baseURL: 'http://127.0.0.1:8770' })
    page = await context.newPage()
    api = await playwright.request.newContext({ baseURL: 'http://127.0.0.1:8770' })
  })

  test.afterAll(async () => {
    await api?.dispose()
    await context?.close()
  })

  test('a. first load online: shell renders and service worker is active', async () => {
    await page.goto('/')
    await expect(page.getByTestId('shell')).toBeVisible()
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
    const sw = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready
      return { active: !!reg.active, script: reg.active?.scriptURL, scope: reg.scope }
    })
    expect(sw.active).toBe(true)
    expect(sw.script).toContain('/sw.js')
    await expect(page.getByTestId('online-state')).toHaveText('Online')
    await expect(page.getByTestId('pending-count')).toHaveText('0')

    await page.getByTestId('new-box').fill('Seed Box')
    await page.getByTestId('add-box').click()
    await expect(page.getByTestId('box-name').filter({ hasText: 'Seed Box' })).toBeVisible()
    await expect(page.getByTestId('pending-count')).toHaveText('0')
    const id = await page.getByTestId('box').filter({ hasText: 'Seed Box' }).getAttribute('data-id')
    expect(id).toBeTruthy()
    seedId = id!
  })

  test('b. offline reload: shell and IndexedDB boxes render without network', async () => {
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByTestId('shell')).toBeVisible()
    await expect(page.getByTestId('online-state')).toHaveText('Offline')
    await expect(page.locator(`[data-id="${seedId}"] [data-testid="box-name"]`)).toHaveText('Seed Box')
    const s = await state()
    expect(s.row_count).toBe(1) // the visible box came from IndexedDB, not the server
  })

  test('c. offline writes: 3 adds + 1 rename queue 4 mutations, server sees none', async () => {
    for (const name of ['Box A', 'Box B', 'Box C']) {
      await page.getByTestId('new-box').fill(name)
      await page.getByTestId('add-box').click()
    }
    const seed = page.locator(`[data-testid="box"][data-id="${seedId}"]`)
    await seed.getByTestId('rename-input').fill('Seed Box Renamed')
    await seed.getByTestId('rename-box').click()

    await expect(page.getByTestId('pending-count')).toHaveText('4')
    const s = await state()
    expect(s.row_count).toBe(1)
    expect(s.seen_count).toBe(1)
    expect(s.server_seq).toBe(1)
  })

  test('d. back online: queue drains, server pull shows the renamed value', async () => {
    await context.setOffline(false)
    await expect(page.getByTestId('online-state')).toHaveText('Online')
    await expect(page.getByTestId('pending-count')).toHaveText('0')
    await expect(page.locator(`[data-id="${seedId}"] [data-testid="box-name"]`)).toHaveText('Seed Box Renamed')

    const pull = (await (await api.get('/api/sync/pull?cursor=0')).json()) as {
      rows: Array<{ data: { name?: string }; server_seq: number }>; cursor: number
    }
    // Pull returns the server log (5 applied mutations), including the earlier
    // Seed Box row that the rename superseded; row_count is 4.
    expect(pull.rows).toHaveLength(5)
    expect(pull.rows.map((r) => r.data.name)).toContain('Seed Box Renamed')
    expect(pull.rows.map((r) => r.server_seq)).toEqual([...pull.rows.map((r) => r.server_seq)].sort((a, b) => a - b))
    expect(pull.cursor).toBe(5)

    const s = await state()
    expect(s.row_count).toBe(4)
    expect(s.seen_count).toBe(5)
  })

  test('e. replaying the same push twice is idempotent (direct fetch)', async () => {
    const before = await state()
    const clientId = await page.evaluate(() => window.__poc.stats().clientId)
    const renamed = before.rows.find((r) => r.data.name === 'Seed Box Renamed')!
    const mutation = {
      client_seq: 1,
      client_id: clientId,
      entity: renamed.entity,
      entity_id: renamed.entity_id,
      op: 'update',
      payload: { name: 'Seed Box Renamed' },
      occurred_at: renamed.updated_at,
    }
    const payload = { client_id: clientId, mutations: [mutation] }
    const r1 = await api.post('/api/sync/push', { data: payload })
    const r2 = await api.post('/api/sync/push', { data: payload })
    expect(r1.ok()).toBe(true)
    expect(r2.ok()).toBe(true)
    expect((await r1.json()).applied).toEqual([1])
    expect((await r2.json()).applied).toEqual([1])
    const after = await state()
    expect(after.seen_count).toBe(before.seen_count)
    expect(after.server_seq).toBe(before.server_seq)
    expect(after.row_count).toBe(before.row_count)
  })

  test('f. second tab shares queue; Web Locks skips concurrent push; no duplicate rows', async () => {
    const tab2 = await context.newPage()
    await tab2.goto('/')
    await expect(tab2.getByTestId('box-name').filter({ hasText: 'Seed Box Renamed' })).toBeVisible()
    await expect(tab2.getByTestId('pending-count')).toHaveText('0')

    await context.setOffline(true)
    await page.getByTestId('new-box').fill('Offline From Tab1')
    await page.getByTestId('add-box').click()
    await tab2.getByTestId('new-box').fill('Offline From Tab2')
    await tab2.getByTestId('add-box').click()
    await expect(page.getByTestId('pending-count')).toHaveText('2')
    await expect(tab2.getByTestId('pending-count')).toHaveText('2')

    await context.setOffline(false)
    await expect(page.getByTestId('pending-count')).toHaveText('0')

    // Hold the lock in tab 1; tab 2 must skip instead of pushing concurrently.
    await page.evaluate(() => { void window.__poc.holdLock() })
    await expect.poll(() => page.evaluate(() => window.__poc.stats().lockHeld)).toBe(true)
    expect(await tab2.evaluate(() => window.__poc.syncNow())).toBe('skipped')
    await page.evaluate(() => window.__poc.releaseLock())

    await expect(page.getByTestId('box-name').filter({ hasText: 'Offline From Tab2' })).toBeVisible()
    await expect(tab2.getByTestId('box-name').filter({ hasText: 'Offline From Tab1' })).toBeVisible()
    await expect(page.getByTestId('pending-count')).toHaveText('0')
    await expect(tab2.getByTestId('pending-count')).toHaveText('0')

    const s = await state()
    expect(s.row_count).toBe(6)
    expect(s.seen_count).toBe(7)
    expect(s.current).toHaveLength(6)
    expect(new Set(s.current.map((r) => r.entity_id)).size).toBe(s.current.length)
  })

  test('g. new service worker version shows the update prompt (registerType prompt)', async () => {
    await api.post('/api/debug/sw-version', { data: { suffix: 'v2-poc' } })
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration()
      await reg?.update()
    })
    await expect(page.getByTestId('update-prompt')).toBeVisible()
    await page.getByTestId('update-button').click()
    await expect(page.getByTestId('update-prompt')).toBeHidden()
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
    await expect(page.getByTestId('shell')).toBeVisible()
  })
})
