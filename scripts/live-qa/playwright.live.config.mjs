import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Playwright configuration for the live NVIDIA QA (Gate B).
 *
 * Separate from the repository's `playwright.config.ts` so the normal test
 * matrix (and the Pages build) are untouched: this config serves the real
 * production build, uses only Chromium, and never starts the mock provider —
 * the whole point is a real model.
 */
const ROOT = process.cwd();
const OUT = process.env.LIVE_OUT ?? 'docs/qa/nvidia-live';
const executablePath = process.env.CHROMIUM_EXECUTABLE ?? undefined;
const recordTrace = process.env.LIVE_TRACE !== '0';

export default defineConfig({
  testDir: join(ROOT, 'tests/e2e'),
  testMatch: /live-nvidia\.spec\.ts/,
  outputDir: join(ROOT, 'test-results/live-nvidia'),
  timeout: 300_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: join(ROOT, OUT, 'playwright-live.json') }]],
  use: {
    baseURL: process.env.LIVE_SITE_URL ?? 'http://127.0.0.1:4173/PKPilot0025/',
    viewport: { width: 1440, height: 900 },
    actionTimeout: 25_000,
    navigationTimeout: 60_000,
    screenshot: 'off',
    video: 'off',
    trace: recordTrace ? { mode: 'on', screenshots: false, snapshots: true, sources: false, attachments: true } : 'off',
    launchOptions: {
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
      ...(executablePath && existsSync(executablePath) ? { executablePath } : {}),
    },
  },
  projects: [{ name: 'live-chromium', use: { browserName: 'chromium' } }],
  webServer: [
    {
      command: `node ${join(ROOT, 'scripts/serve.mjs')} dist 4173 /PKPilot0025/`,
      url: 'http://127.0.0.1:4173/PKPilot0025/',
      cwd: ROOT,
      reuseExistingServer: true,
      timeout: 90_000,
    },
  ],
});
