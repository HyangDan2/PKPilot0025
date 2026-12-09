import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

// This QA container has no root/apt; the browsers run with the shared libraries
// extracted under /workspace/.libs (see scripts/fetch-browser-libs.py).
process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = '1';
process.env.LD_LIBRARY_PATH = ['/workspace/.libs', '/workspace/.libs/usr/lib/x86_64-linux-gnu', process.env.LD_LIBRARY_PATH]
  .filter(Boolean)
  .join(':');

const chromiumExecutable = [
  '/workspace/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell',
  '/workspace/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell',
].find((path) => existsSync(path));
const firefoxExecutable = '/workspace/.cache/ms-playwright/firefox-1495/firefox/firefox';
const webkitExecutable = '/workspace/.cache/ms-playwright/webkit-2388/pw_run.sh';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ['list'],
    ['json', { outputFile: 'docs/qa/playwright-results.json' }],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],
  use: {
    baseURL: 'http://127.0.0.1:4173/PKPilot0025/',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 20_000,
    navigationTimeout: 45_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, launchOptions: { executablePath: chromiumExecutable, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] } },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 }, launchOptions: { executablePath: firefoxExecutable } },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 }, launchOptions: { executablePath: webkitExecutable } },
    },
  ],
  webServer: [
    {
      command: 'node scripts/serve.mjs dist 4173 /PKPilot0025/',
      url: 'http://127.0.0.1:4173/PKPilot0025/',
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: 'node scripts/mock-provider.mjs 4280 4281',
      url: 'http://127.0.0.1:4280/v1/models',
      reuseExistingServer: true,
      timeout: 30_000,
    },
  ],
});
