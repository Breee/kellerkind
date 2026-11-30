import { defineConfig } from '@playwright/test'

// Smoke test against the docker compose stack of `make smoke` (KK-ARCH-09).
export default defineConfig({
  testDir: '.',
  testMatch: 'compose.spec.ts',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: 'list',
  use: {
    baseURL: process.env.SMOKE_BASE_URL,
    browserName: 'chromium',
    headless: true,
    viewport: { width: 390, height: 844 },
  },
})
