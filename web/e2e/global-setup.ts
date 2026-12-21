// Starts the real Go server once, redeems the bootstrap setup link and writes
// a Playwright storage state so every test runs as a signed-in household member.
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')
const log = join(here, '.server.log')

export default async function globalSetup() {
  const port = process.env.E2E_PORT ?? '8092'
  const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${port}`
  const dataDir = mkdtempSync(join(tmpdir(), 'kellerkind-e2e-'))
  const child: ChildProcess = spawn('go', ['run', './cmd/kellerkind', 'serve'], {
    cwd: root,
    env: {
      ...process.env,
      LISTEN: `:${port}`,
      BASE_URL: baseURL,
      DATA_DIR: dataDir,
      BOOTSTRAP_ADMIN: 'bree',
      SESSION_SECRET: 'e2e-session-secret-1234567890',
      DATA_KEY: 'e2e-data-key-123456789012345678901234567890',
      DEFAULT_LOCALE: 'de',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout?.on('data', (chunk: Buffer) => { output += chunk.toString(); append(chunk) })
  child.stderr?.on('data', (chunk: Buffer) => { output += chunk.toString(); append(chunk) })

  try {
    for (let i = 0; i < 180; i++) {
      if (/setup_url=\S+/.test(output)) break
      try {
        const health = await fetch(`${baseURL}/api/health`)
        if (health.ok && /setup_url=\S+/.test(output)) break
      } catch { /* still starting */ }
      await new Promise((done) => setTimeout(done, 250))
    }
    const match = output.match(/setup_url=(\S+)/)
    if (!match) throw new Error(`Go server did not print a setup URL:\n${output.slice(-3000)}`)

    // The bootstrap log prints the SPA URL (/setup/<token>); the API that
    // redeems it lives at /api/setup/<token> (KK-API-01).
    const token = new URL(match[1]).pathname.split('/').pop()
    const redeemed = await fetch(`${baseURL}/api/setup/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseURL },
      body: JSON.stringify({ password: 'e2e-password-12345' }),
    })
    if (!redeemed.ok) throw new Error(`setup redeem failed: ${redeemed.status} ${await redeemed.text()}`)
    const cookies = (redeemed.headers.getSetCookie() ?? []).map((raw) => {
      const [pair] = raw.split(';')
      const index = pair.indexOf('=')
      return {
        name: pair.slice(0, index),
        value: pair.slice(index + 1),
        domain: 'localhost',
        path: '/',
        expires: -1,
        httpOnly: true,
        secure: false,
        sameSite: 'Lax' as const,
      }
    })
    if (!cookies.length) throw new Error('setup response had no session cookie')
    writeFileSync(process.env.E2E_STORAGE_STATE ?? join(here, '.storage.json'), JSON.stringify({ cookies, origins: [] }))
    writeFileSync(log, output)
  } catch (error) {
    child.kill('SIGKILL')
    throw error
  }

  return async () => {
    child.kill('SIGKILL')
  }
}

function append(chunk: Buffer) {
  try { writeFileSync(log, chunk, { flag: 'a' }) } catch { /* log is best effort */ }
}
