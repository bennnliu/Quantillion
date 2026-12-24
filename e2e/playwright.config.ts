import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';
import type { WorkerOptions } from './helpers/test';

// The dev container ships Chromium for @playwright/test 1.63.0 here. CI and other machines use the default.
if (!process.env.CI && !process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync('/opt/pw-browsers')) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = '/opt/pw-browsers';
}

// Needs `npm run build` first. There is no `webServer`: every worker starts its own server with its own memory store
// and clock, on E2E_PORT (8090) plus the worker number. See helpers/server.ts.
export default defineConfig<object, WorkerOptions>({
  testDir: './tests',
  outputDir: '../test-results',
  workers: Number(process.env.E2E_WORKERS) || 4,
  fullyParallel: true,
  retries: 0,
  forbidOnly: !!process.env.CI,
  // Limits for a slow, busy machine. No assertion relies on something being quick.
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? [['list'], ['html', { outputFolder: '../playwright-report', open: 'never' }]] : 'list',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
});
