import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:8770',
    browserName: 'chromium',
    headless: true,
    serviceWorkers: 'allow',
    viewport: { width: 1000, height: 800 },
  },
})
