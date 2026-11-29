import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:8766',
    headless: true,
  },
  webServer: {
    command: './.bin/server -data .data -web server/web',
    url: 'http://127.0.0.1:8766/api/healthz',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
