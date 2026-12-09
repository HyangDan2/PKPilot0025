/**
 * Captures the 14 product screenshots from the production build with the
 * deterministic provider. No mockups, no generated images: every pixel is the
 * running application.
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdir, copyFile } from 'node:fs/promises';
import { CHROMIUM_EXECUTABLE, LAUNCH_ARGS } from './browser-env.mjs';
import { startStaticServer } from './static-server.mjs';

const mock = spawn('node', ['scripts/mock-provider.mjs', '4280', '4281'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 800));
const server = await startStaticServer({ root: 'dist', port: 4293 });
const browser = await chromium.launch({ executablePath: CHROMIUM_EXECUTABLE, args: LAUNCH_ARGS });
await mkdir('docs/screenshots', { recursive: true });

const baseSettings = {
  version: 1,
  theme: 'dark',
  locale: 'en',
  onboardingDone: true,
  tutorialDone: true,
  providers: [{ id: 'shot', name: 'Demo provider', baseUrl: 'http://127.0.0.1:4280/v1', modelId: 'mock-model-1', models: ['mock-model-1'], createdAt: 1 }],
  activeProviderId: 'shot',
  runtime: { maxIterations: 6, runTimeoutMs: 120000, toolTimeoutMs: 15000, autoApproveReads: true, allowlist: [] },
  ui: { sidebarCollapsed: false, inspectorCollapsed: false, sidebarWidth: 272, inspectorWidth: 372 },
};

async function newContext(settings = baseSettings, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await context.addInitScript((value) => localStorage.setItem('runa.settings.v1', JSON.stringify(value)), settings);
  return context;
}

async function keyAndReady(page) {
  await page.getByTestId('open-settings').click();
  await page.getByRole('button', { name: 'AI Provider', exact: true }).click();
  await page.getByTestId('provider-key').fill('test-key-valid');
  await page.getByTestId('provider-save').click();
  await page.keyboard.press('Escape');
}

async function waitAnswer(page, text) {
  const last = page.locator('.message-assistant .markdown').last();
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if ((await last.count()) && (await last.innerText().catch(() => '')).includes(text)) return;
    await page.waitForTimeout(50);
  }
  throw new Error(`answer not found: ${text}`);
}

// 01 onboarding (no settings)
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${server.url}app/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'docs/screenshots/01-onboarding.png' });
  await context.close();
}

const context = await newContext();
const page = await context.newPage();
await page.goto(`${server.url}app/`, { waitUntil: 'networkidle' });
await keyAndReady(page);

// 06 settings
await page.getByTestId('open-settings').click();
await page.getByRole('button', { name: 'AI Provider', exact: true }).click();
await page.waitForTimeout(250);
await page.screenshot({ path: 'docs/screenshots/06-settings-provider.png' });
await page.keyboard.press('Escape');

// 07 samples
await page.getByTestId('open-samples').click();
await page.waitForTimeout(300);
await page.screenshot({ path: 'docs/screenshots/07-samples.png' });
await page.getByRole('button', { name: /CSV data analysis/ }).first().click();
await page.getByRole('button', { name: 'Open sample' }).click();
await page.waitForTimeout(600);

// run S05
await page.getByTestId('composer-input').fill('[[S05]] Analyse data/sales-2026.csv and chart monthly revenue.');
await page.getByTestId('send-button').click();
await waitAnswer(page, 'December 2026');
await page.waitForTimeout(300);

// 02 desktop main
await page.screenshot({ path: 'docs/screenshots/02-desktop-main.png' });

// 05 inspector graph
await page.getByTestId('tab-graph').click();
await page.waitForTimeout(300);
await page.screenshot({ path: 'docs/screenshots/05-runtime-inspector.png' });

// 09 chart expanded
const chart = page.locator('.chart-card').first();
await chart.locator('button').click();
await page.waitForTimeout(300);
await chart.scrollIntoViewIfNeeded();
await page.screenshot({ path: 'docs/screenshots/09-chart-artifact.png' });

// 10 workspace files
await page.getByTestId('tab-tools').click();
await page.waitForTimeout(300);
await page.screenshot({ path: 'docs/screenshots/10-workspace-files.png' });

// 03 light + Korean
await page.evaluate(() => {
  const raw = localStorage.getItem('runa.settings.v1');
  if (!raw) return;
  const settings = JSON.parse(raw);
  settings.theme = 'light';
  settings.locale = 'ko';
  localStorage.setItem('runa.settings.v1', JSON.stringify(settings));
});
await page.reload();
await page.waitForTimeout(900);
await page.screenshot({ path: 'docs/screenshots/03-desktop-light.png' });

// back to dark/en for approval scene
await page.evaluate(() => {
  const raw = localStorage.getItem('runa.settings.v1');
  if (!raw) return;
  const settings = JSON.parse(raw);
  settings.theme = 'dark';
  settings.locale = 'en';
  localStorage.setItem('runa.settings.v1', JSON.stringify(settings));
});
await page.reload();
await page.waitForTimeout(600);
await keyAndReady(page);
await page.getByTestId('open-samples').click();
await page.getByRole('button', { name: /Tool permission demonstration/ }).first().click();
await page.getByRole('button', { name: 'Open sample' }).click();
await page.waitForTimeout(600);
await page.getByTestId('composer-input').fill('[[S17]] Overwrite the policy and call the API.');
await page.getByTestId('send-button').click();
await page.getByTestId('approval-approve').waitFor({ timeout: 30_000 });
await page.waitForTimeout(300);
await page.screenshot({ path: 'docs/screenshots/08-approval.png' });
await page.getByTestId('approval-deny').click();
await page.waitForTimeout(300);

// 04 mobile main
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(500);
await page.screenshot({ path: 'docs/screenshots/04-mobile-main.png' });

await context.close();

// dashboards and docs
for (const [route, file] of [
  ['report/', '11-engineering-dashboard.png'],
  ['qa/', '12-qa-dashboard.png'],
  ['benchmark/', '13-benchmark-dashboard.png'],
  ['docs/', '14-docs-site.png'],
]) {
  const dash = await newContext(baseSettings, { width: 1440, height: 900 });
  const dashPage = await dash.newPage();
  await dashPage.goto(`${server.url}${route}`, { waitUntil: 'networkidle' });
  await dashPage.waitForTimeout(700);
  await dashPage.screenshot({ path: `docs/screenshots/${file}` });
  await dash.close();
}

await browser.close();
await server.close();
mock.kill();

const downloads = '/workspace/downloads/pkpilot0025-bna-01';
await mkdir(downloads, { recursive: true });
for (const file of ['02-desktop-main.png', '04-mobile-main.png', '05-runtime-inspector.png', '11-engineering-dashboard.png', '12-qa-dashboard.png', '09-chart-artifact.png']) {
  await copyFile(`docs/screenshots/${file}`, `${downloads}/${file}`);
}
console.log('screenshots captured');
