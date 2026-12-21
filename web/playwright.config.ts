import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:8092'
const fixture = resolve(dirname(fileURLToPath(import.meta.url)), 'e2e', 'fixtures', 'qr.mjpeg')

export default defineConfig({
  globalSetup: './e2e/global-setup.ts',
  testDir: './e2e',
  testIgnore: ['auth.spec.ts', 'barcode-camera.spec.ts', 'shopping.spec.ts', 'compose.spec.ts'], // each owns its own config/fixture
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: 'list',
  use: {
    baseURL,
    storageState: 'e2e/.storage.json',
    browserName: 'chromium',
    headless: true,
    serviceWorkers: 'allow',
    viewport: { width: 390, height: 844 },
    trace: 'off',
    permissions: ['camera'],
    launchOptions: {
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        `--use-file-for-fake-video-capture=${fixture}`,
        '--autoplay-policy=no-user-gesture-required',
      ],
    },
  },
})
