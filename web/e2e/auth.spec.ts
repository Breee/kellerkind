import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from './test'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const BASE = 'http://localhost:8093'
const GATE_BASE = 'http://localhost:8094'
const PASSWORD = 'correct-horse-battery-staple'
const NEW_PASSWORD = 'a-new-correct-horse-42'

test.use({ baseURL: BASE })

interface Started {
  base: string
  setupURL: string
  child: ChildProcess
  stop: () => void
}

function freePort(port: number): void {
  try {
    const out = execFileSync('ss', ['-ltnp'], { encoding: 'utf8' })
    for (const line of out.split('\n')) {
      if (!line.includes(`:${port} `)) continue
      const match = line.match(/pid=(\d+)/)
      if (match) process.kill(Number(match[1]), 'SIGKILL')
    }
  } catch {
    // No listener or ss unavailable; the spawn below will report a real error.
  }
}

async function startServer(port: number, extra: Record<string, string> = {}): Promise<Started> {
  freePort(port)
  // WebAuthn RP IDs must be hostnames, not IP addresses (see ai-docs/caveats.md C-01).
  const base = `http://localhost:${port}`
  const dataDir = mkdtempSync(join(tmpdir(), `kellerkind-auth-${port}-`))
  const env: Record<string, string> = {
    ...process.env,
    LISTEN: `:${port}`,
    BASE_URL: base,
    DATA_DIR: dataDir,
    SESSION_SECRET: 'e2e-session-secret-at-least-16',
    DATA_KEY: 'e2e-data-key-at-least-32-characters-long',
    DEFAULT_LOCALE: 'de',
    TRUST_PROXY_HEADERS: 'true',
    BOOTSTRAP_ADMIN: port === 8093 ? 'admin' : 'gateadmin',
    ...extra,
  }
  const child = spawn('go', ['run', './cmd/kellerkind', 'serve'], {
    cwd: root,
    env,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  child.stdout.on('data', (chunk: Buffer) => { log += chunk.toString() })
  child.stderr.on('data', (chunk: Buffer) => { log += chunk.toString() })
  const stop = () => {
    try {
      if (child.pid) process.kill(-child.pid, 'SIGTERM')
    } catch {
      // Already stopped.
    }
  }
  for (let attempt = 0; attempt < 600; attempt++) {
    const match = log.match(/setup_url=(\S+)/)
    if (match) {
      const health = await fetch(`${base}/api/health`).catch(() => null)
      const token = match[1].split('/').pop()
      const setup = await fetch(`${base}/api/setup/${token}`).catch(() => null)
      if (health?.ok && setup?.ok) return { base, setupURL: match[1], child, stop }
    }
    if (child.exitCode !== null) throw new Error(`server exited:\n${log}`)
    await new Promise((done) => setTimeout(done, 100))
  }
  stop()
  throw new Error(`server did not start:\n${log}`)
}

function base32decode(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const clean = input.toUpperCase().replace(/=+$/, '').replace(/\s/g, '')
  let bits = ''
  for (const char of clean) {
    const index = alphabet.indexOf(char)
    if (index < 0) throw new Error(`bad base32 char ${char}`)
    bits += index.toString(2).padStart(5, '0')
  }
  const bytes: number[] = []
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2))
  return Buffer.from(bytes)
}

function totp(secret: string): string {
  const counter = Math.floor(Date.now() / 30_000)
  const buf = Buffer.alloc(8)
  buf.writeBigUInt64BE(BigInt(counter))
  const digest = createHmac('sha1', base32decode(secret)).update(buf).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const value = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000
  return value.toString().padStart(6, '0')
}

async function signIn(page: Page, username: string, password: string, code?: () => string) {
  // The one-time "create a passkey" offer appears asynchronously after login.
  const later = page.getByRole('button', { name: 'Später', exact: true })
  await page.goto('/login')
  await expect(page.getByAltText('Kellerkind')).toBeVisible()
  await page.locator('#username').fill(username)
  await page.locator('#password').fill(password)
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click()
  if (code) {
    await expect(page.locator('#code')).toBeVisible()
    const submitCode = page.getByRole('button', { name: 'Mit Code anmelden' })
    // A code can expire between filling and submitting; retry with a fresh one.
    for (let attempt = 0; attempt < 3; attempt++) {
      await page.locator('#code').fill(code())
      await submitCode.click()
      await expect(later).toBeVisible({ timeout: 3_000 }).catch(() => undefined)
      if (!(await page.getByRole('alert').count())) break
    }
  }
  await expect(later).toBeVisible({ timeout: 5_000 }).catch(() => undefined)
  if (await later.count()) await later.click()
  await expect(page).toHaveURL(/\/scan$/)
}

async function apiSignIn(page: Page, username: string, password: string, secondFactor?: string) {
  const response = await page.request.post(`${BASE}/api/login`, {
    data: { username, password, ...(secondFactor ? { totp: secondFactor } : {}) },
  })
  if (!response.ok()) console.log(`API_LOGIN_FAIL=${response.status()} ${await response.text()}`)
  expect(response.ok()).toBeTruthy()
}

let server: Started
let gate: Started
let aliceSetupURL = ''
let adminTotpSecret = ''
let adminRecoveryCode = ''
let totpConfirmStep = 0

async function waitForFreshTotpStep(): Promise<void> {
  while (Math.floor(Date.now() / 30_000) <= totpConfirmStep) {
    await new Promise((done) => setTimeout(done, 200))
  }
}

let clientIp = 0
test.beforeEach(async ({ context }) => {
  clientIp++
  // Distinct client addresses keep the 10/15min login limit per test.
  await context.setExtraHTTPHeaders({ 'X-Forwarded-For': `10.42.${clientIp}.7` })
})

test.beforeAll(async () => {
  server = await startServer(8093)
  gate = await startServer(8094, { REQUIRE_TWO_FACTOR: 'admin' })
  console.log(`SETUP_URL=${server.setupURL}`)
  console.log(`GATE_SETUP_URL=${gate.setupURL}`)
})

test.afterAll(() => {
  server?.stop()
  gate?.stop()
})

test('1. setup password signs in and /me is authenticated', async ({ page }) => {
  await page.goto(server.setupURL)
  await expect(page.getByRole('heading', { name: /Hallo admin/ })).toBeVisible()
  await page.locator('#password').fill(PASSWORD)
  await page.locator('#repeat').fill(PASSWORD)
  await page.getByRole('button', { name: 'Passwort speichern' }).click()
  await expect(page).toHaveURL(/\/scan$/)
  const response = await page.request.get(`${BASE}/api/me`)
  expect(await response.json()).toMatchObject({ authenticated: true, username: 'admin' })
  console.log(`SETUP_ME=${response.status()} ${JSON.stringify(await response.json())}`)
})

test('2. login error is uniform and correct credentials sign in', async ({ page }) => {
  await page.goto('/login')
  await expect(page.locator('#password')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mit Passkey anmelden' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mit Passwort anmelden' })).toHaveCount(0)
  await page.locator('#username').fill('nobody')
  await page.locator('#password').fill('wrong-password')
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Benutzername oder Passwort stimmt nicht.')
  await page.locator('#username').fill('admin')
  await page.locator('#password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click()
  await page.getByRole('button', { name: 'Später' }).click()
  await expect(page).toHaveURL(/\/scan$/)
})

test('3. password change ends the other session', async ({ page, browser }) => {
  const other = await browser.newContext({ baseURL: BASE, extraHTTPHeaders: { 'X-Forwarded-For': '10.42.99.3' } })
  const otherPage = await other.newPage()
  await signIn(page, 'admin', PASSWORD)
  await signIn(otherPage, 'admin', PASSWORD)

  await page.goto('/more/account')
  await page.locator('#pw-current').fill(PASSWORD)
  await page.locator('#pw-new').fill(NEW_PASSWORD)
  await page.locator('#pw-repeat').fill(NEW_PASSWORD)
  await page.getByRole('button', { name: 'Passwort ändern' }).click()
  await expect(page.getByRole('status')).toContainText('Passwort geändert')

  const otherMe = await otherPage.request.get(`${BASE}/api/me`)
  expect(await otherMe.json()).toMatchObject({ authenticated: false })
  console.log(`OTHER_SESSION_AFTER_CHANGE=${JSON.stringify(await otherMe.json())}`)
  await other.close()
})

test('4. TOTP enrolment produces a QR and a code login works', async ({ page }) => {
  await signIn(page, 'admin', NEW_PASSWORD)
  await page.goto('/more/account')
  await page.getByRole('button', { name: 'Einrichten' }).click()
  await expect(page.locator('img[src^="data:image/png"]')).toBeVisible()
  const secretText = await page.locator('p.font-mono').innerText()
  adminTotpSecret = secretText.replace(/^.*:\s*/, '').trim()
  totpConfirmStep = Math.floor(Date.now() / 30_000)
  await page.locator('#totp-code').fill(totp(adminTotpSecret))
  await page.getByRole('button', { name: 'Aktivieren' }).click()
  await expect(page.getByText('Deine Wiederherstellungscodes')).toBeVisible()
  const recovery = await page.locator('ul.font-mono li').allInnerTexts()
  expect(recovery).toHaveLength(8)
  adminRecoveryCode = recovery[0]
  console.log(`RECOVERY_CODES=${recovery.length}`)

  await page.getByRole('button', { name: 'Abmelden' }).last().click()
  await expect(page).toHaveURL(/\/login$/)
  // The backend rejects reuse of the confirmation time step; wait for the next one.
  await waitForFreshTotpStep()
  await signIn(page, 'admin', NEW_PASSWORD, () => totp(adminTotpSecret))
  const me = await page.request.get(`${BASE}/api/me`)
  expect(await me.json()).toMatchObject({ authenticated: true, has_totp: true })
})

test('5. admin creates a user, shows a setup link and edits the household', async ({ page }) => {
  await apiSignIn(page, 'admin', NEW_PASSWORD, adminRecoveryCode)
  await page.goto('/more/users')
  await page.getByRole('button', { name: 'Neuer Benutzer' }).click()
  await page.locator('#username').fill('alice')
  await page.locator('#display_name').fill('Alice')
  await page.getByRole('button', { name: 'Anlegen' }).click()
  const setupInput = page.getByRole('textbox', { name: /Einrichtungslink für alice/ })
  await expect(setupInput).toBeVisible()
  aliceSetupURL = await setupInput.inputValue()
  expect(aliceSetupURL).toMatch(/\/setup\/[\w-]+$/)
  console.log(`CREATED_SETUP_URL=${aliceSetupURL}`)
  await expect(page.getByTestId('user-sheet')).toHaveCount(0)
  await page.getByTestId('link-sheet').getByRole('button', { name: 'Schließen' }).click()

  const users = await page.request.get(`${BASE}/api/users`).then((r) => r.json())
  const alice = (users.users as { username: string; active: boolean }[]).find((u) => u.username === 'alice')
  expect(alice).toMatchObject({ active: true })

  await page.getByRole('switch', { name: 'alice deaktivieren' }).click()
  await expect.poll(async () => {
    const list = await page.request.get(`${BASE}/api/users`).then((r) => r.json())
    return (list.users as { username: string; active: boolean }[]).find((u) => u.username === 'alice')?.active
  }).toBe(false)
  await page.getByRole('switch', { name: 'alice aktivieren' }).click()

  await page.goto('/more/settings')
  await page.locator('#household_name').fill('')
  await page.locator('#household_name').fill('Test Home')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect.poll(async () => {
    const instance = await page.request.get(`${BASE}/api/instance`).then((r) => r.json())
    return instance.household_name
  }).toBe('Test Home')
})

test('6. passkey setup and discoverable login with a virtual authenticator', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: BASE, extraHTTPHeaders: { 'X-Forwarded-For': '10.42.99.6' } })
  const passkeyPage = await context.newPage()
  const cdp = await context.newCDPSession(passkeyPage)
  await cdp.send('WebAuthn.enable', { enableUI: false })
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
    },
  })
  console.log(`VIRTUAL_AUTHENTICATOR=${authenticatorId}`)

  await passkeyPage.goto(aliceSetupURL)
  await passkeyPage.getByRole('button', { name: 'Mit Passkey einrichten' }).click()
  await expect(passkeyPage).toHaveURL(/\/scan$/, { timeout: 20_000 })
  let me = await passkeyPage.request.get(`${BASE}/api/me`).then((r) => r.json())
  expect(me).toMatchObject({ authenticated: true, username: 'alice', has_passkey: true })
  console.log(`PASSKEY_SETUP_ME=${JSON.stringify(me)}`)

  await context.clearCookies()
  await passkeyPage.evaluate(() => localStorage.clear())
  // The virtual authenticator would answer the autofill request by itself; hold it until the button is pressed.
  await cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled: false })
  await passkeyPage.goto('/login')
  await expect(passkeyPage.locator('#username')).toBeVisible()
  await passkeyPage.waitForTimeout(1000)
  await expect(passkeyPage).toHaveURL(/\/login$/)
  await passkeyPage.getByRole('button', { name: 'Mit Passkey anmelden' }).click()
  await cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled: true })
  await expect(passkeyPage).toHaveURL(/\/scan$/, { timeout: 20_000 })
  me = await passkeyPage.request.get(`${BASE}/api/me`).then((r) => r.json())
  expect(me).toMatchObject({ authenticated: true, username: 'alice' })
  console.log(`PASSKEY_LOGIN_ME=${JSON.stringify(me)}`)

  await passkeyPage.goto('/more/account')
  const keys = await passkeyPage.request.get(`${BASE}/api/me/passkeys`).then((r) => r.json())
  expect(keys.passkeys).toHaveLength(1)
  await context.close()
})

test('7. a reused setup link shows the invalid state', async ({ page }) => {
  await page.goto(aliceSetupURL)
  await expect(page.getByRole('heading', { name: 'Link ungültig' })).toBeVisible()
  await expect(page.getByText(/abgelaufen oder wurde schon benutzt/)).toBeVisible()
})

test('8. REQUIRE_TWO_FACTOR locks every route but the account page', async ({ page }) => {
  await page.goto(gate.setupURL)
  await page.locator('#password').fill(PASSWORD)
  await page.locator('#repeat').fill(PASSWORD)
  await page.getByRole('button', { name: 'Passwort speichern' }).click()
  await expect(page).toHaveURL(/\/more\/account$/)
  await expect(page.getByRole('alert').filter({ hasText: 'zweiter Anmeldeschritt' })).toBeVisible()

  await page.goto(`${GATE_BASE}/scan`)
  await expect(page).toHaveURL(/\/more\/account$/)

  await page.getByRole('button', { name: 'Einrichten' }).click()
  const secret = (await page.locator('p.font-mono').innerText()).replace(/^.*:\s*/, '').trim()
  await page.locator('#totp-code').fill(totp(secret))
  await page.getByRole('button', { name: 'Aktivieren' }).click()
  await expect(page.getByText('Deine Wiederherstellungscodes')).toBeVisible()

  await page.goto(`${GATE_BASE}/scan`)
  await expect(page).toHaveURL(/\/scan$/)
})
