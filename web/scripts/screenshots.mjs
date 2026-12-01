#!/usr/bin/env node
// Makes the README screenshots: starts a fresh server, seeds it with
// scripts/seed-demo.mjs and captures the real app. Run: cd web && npm run screenshots
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const out = join(root, 'docs/screenshots')
const port = process.env.SHOTS_PORT ?? '8097'
const base = `http://localhost:${port}`
const password = 'screenshots-12345'

execFileSync('npm', ['run', 'build'], { cwd: join(root, 'web'), stdio: 'ignore' })
const server = spawn('go', ['run', './cmd/kellerkind', 'serve'], {
  cwd: root,
  env: {
    ...process.env, LISTEN: `:${port}`, BASE_URL: base, DATA_DIR: mkdtempSync(join(tmpdir(), 'kellerkind-shots-')),
    BOOTSTRAP_ADMIN: 'bree', SESSION_SECRET: 'screenshots-session-secret-123', DEFAULT_LOCALE: 'de',
    DATA_KEY: 'screenshots-data-key-1234567890123456789012',
  },
  stdio: ['ignore', 'pipe', 'pipe'], detached: true,
})
let log = ''
server.stdout.on('data', (chunk) => { log += chunk })
server.stderr.on('data', (chunk) => { log += chunk })
const stop = () => { try { process.kill(-server.pid, 'SIGKILL') } catch { /* already gone */ } }

try {
  for (let i = 0; i < 240 && !/setup_url=\S+/.test(log); i++) await new Promise((done) => setTimeout(done, 250))
  const setup = log.match(/setup_url=(\S+)/)?.[1]
  if (!setup) throw new Error(`server did not start:\n${log.slice(-2000)}`)
  const seeded = execFileSync('node', [join(root, 'scripts/seed-demo.mjs'), base, setup, password], { encoding: 'utf8' })
  const boxID = (code) => seeded.match(new RegExp(`${code}\\s+(\\S+)`))[1]

  mkdirSync(out, { recursive: true })
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
  for (const [kind, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1440, height: 900 }]]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2, permissions: ['camera'], locale: 'de-DE' })
    const page = await context.newPage()
    const shot = async (name) => {
      await page.waitForTimeout(600)
      await page.screenshot({ path: join(out, `${kind}-${name}.png`) })
    }
    await page.goto(`${base}/login`)
    await page.getByLabel('Benutzername').waitFor()
    await page.screenshot({ path: join(out, `${kind}-login.png`) })
    await page.getByLabel('Benutzername').fill('bree')
    await page.getByLabel('Passwort', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Anmelden', exact: true }).click()
    await page.getByRole('button', { name: 'Später' }).click()

    await page.goto(`${base}/boxes`)
    await page.getByTestId('box-grid').first().waitFor()
    await shot('boxes')

    await page.goto(`${base}/boxes/${boxID('FROST-FACH-104')}`)
    await page.getByTestId('item-row').first().waitFor()
    await shot('box')

    await page.goto(`${base}/boxes/${boxID('WINTER-JACKE-105')}`)
    await page.getByRole('button', { name: 'Artikel hinzufügen' }).click()
    const sheet = page.getByTestId('item-sheet')
    await sheet.getByLabel('Name', { exact: true }).fill('Schlafsack')
    await sheet.getByTestId('name-search').click()
    await sheet.getByTestId('name-hits').waitFor()
    await shot('add')

    await page.goto(`${base}/expiry`)
    await page.getByTestId('expiry-row').first().waitFor()
    await shot('expiry')

    await page.goto(`${base}/search`)
    await page.getByTestId('search-input').fill('schla')
    await page.getByTestId('search-result').first().waitFor()
    await shot('search')

    await page.goto(`${base}/scan`)
    await page.getByTestId('scan-start').waitFor()
    await shot('scan')

    await page.goto(`${base}/plan`)
    await page.getByTestId('plan-link').filter({ hasText: 'Keller' }).click()
    await page.getByTestId('plan-block').filter({ hasText: 'Regal A' }).click()
    await page.getByTestId('shelf-sheet').getByTestId('shelf-box').first().waitFor()
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="shelf-sheet"] [data-testid="shelf-box"]')]
      .every((chip) => chip.getBoundingClientRect().bottom <= chip.closest('[data-compartment]').getBoundingClientRect().bottom))
    await shot('plan')

    await page.goto(`${base}/more`)
    await page.getByRole('main').getByRole('link', { name: 'Kategorien' }).waitFor()
    if (kind === 'desktop') await shot('more')

    await page.goto(`${base}/print`)
    await page.getByTestId('print-source-boxes').click()
    await page.getByTestId('print-select-all').click()
    await page.getByTestId('print-label').first().waitFor()
    await page.getByTestId('print-sheet').scrollIntoViewIfNeeded()
    await shot('print')
    await context.close()
  }
  await browser.close()
  console.log(`screenshots written to ${out}`)
} finally {
  stop()
}
