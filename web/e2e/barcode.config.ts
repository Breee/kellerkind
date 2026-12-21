import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

// The EAN fixture needs a different fake camera file, so this project owns
// its own Go server/storage state on port 8095.
process.env.E2E_PORT = '8095'
process.env.E2E_BASE_URL = 'http://localhost:8095'

const baseURL = 'http://localhost:8095'
const here = dirname(fileURLToPath(import.meta.url))
process.env.E2E_STORAGE_STATE = resolve(here, '.storage-barcode.json')
const fixture = resolve(here, 'fixtures', 'ean13.mjpeg')

export default defineConfig({
  globalSetup: './global-setup.ts',
  testDir: '.',
  testMatch: ['barcode-camera.spec.ts', 'shopping.spec.ts'],
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  reporter: 'list',
  use: {
    baseURL,
    storageState: resolve(here, '.storage-barcode.json'),
    browserName: 'chromium',
    headless: true,
    serviceWorkers: 'allow',
    viewport: { width: 390, height: 844 },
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
