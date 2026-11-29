import { defineConfig } from '@playwright/test'

// The auth spec owns its Go servers (8093/8094) and needs no shared fixtures.
export default defineConfig({
  testDir: '.',
  testMatch: 'auth.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:8093',
    browserName: 'chromium',
    headless: true,
    viewport: { width: 390, height: 844 },
  },
})
