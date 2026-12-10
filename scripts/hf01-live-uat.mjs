#!/usr/bin/env node
/**
 * WO-BNA-HF01 · Live UAT against the GitHub Pages deployment.
 *
 * Launch Demo → Scenario 1 → 2 → 3 → open the generated file → close the viewer
 * → Scenario 4, with the service worker in play, plus a version check that the
 * page really is the new build and not a cached older bundle.
 *
 *   node scripts/hf01-live-uat.mjs [baseUrl] [outDir]
 */
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = '1';
process.env.LD_LIBRARY_PATH = ['/workspace/.libs', '/workspace/.libs/usr/lib/x86_64-linux-gnu', process.env.LD_LIBRARY_PATH]
  .filter(Boolean)
  .join(':');

const CHROMIUM = [
  '/workspace/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell',
  '/workspace/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell',
].find((candidate) => existsSync(candidate));
const baseUrl = (process.argv[2] ?? 'https://hyangdan2.github.io/PKPilot0025/').replace(/\/?$/, '/');
const outDir = process.argv[3] ?? '/workspace/downloads/pkpilot0025-hf01/live';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROMIUM, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 240));
});
page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`.slice(0, 240)));

const report = { baseUrl, startedAt: new Date().toISOString(), steps: [], consoleErrors };

async function state() {
  await page.getByTestId('tab-state').click().catch(() => undefined);
  await sleep(150);
  const snapshot = await page.evaluate(() => {
    const text = document.querySelector('.state-view')?.textContent ?? '';
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  });
  return {
    status: snapshot?.status ?? null,
    turnId: snapshot?.turnId ?? null,
    messages: snapshot?.messages ?? null,
    checkpointId: snapshot?.checkpoint?.checkpointId ?? null,
    pendingNodes: snapshot?.pendingNodes ?? null,
  };
}

async function shot(name) {
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file });
  return file;
}

async function sendScenario(id) {
  await page.getByTestId('scenario-select').selectOption(id);
  await page.getByTestId('use-sample-prompt').click();
  await page.getByTestId('send-button').click();
  await page.getByTestId('stop-button').waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined);
  await page.getByTestId('stop-button').waitFor({ state: 'detached', timeout: 120_000 });
  await sleep(500);
}

// 0. Landing page and the demo CTA.
await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
await page.getByTestId('hero-demo').waitFor({ timeout: 45_000 });
report.landing = { title: await page.title(), demoHref: await page.getByTestId('hero-demo').getAttribute('href') };
await shot('01-live-landing');

// 1. Launch Demo. A first-time visitor also gets the onboarding dialog.
await page.getByTestId('hero-demo').click();
await page.getByTestId('mock-banner').waitFor({ timeout: 60_000 });
report.onboarding = { shown: false, dismissedBy: null };
if (await page.getByTestId('onboarding-start-demo').isVisible().catch(() => false)) {
  report.onboarding = { shown: true, dismissedBy: 'onboarding-start-demo' };
  await page.getByTestId('onboarding-start-demo').click();
  await sleep(600);
}
if (await page.locator('.modal-layer').count()) {
  report.onboarding = { shown: true, dismissedBy: 'escape' };
  await page.keyboard.press('Escape');
  await sleep(400);
}
await page.getByTestId('composer-input').waitFor();
await page.locator('.app').waitFor();
report.version = {
  deployedUrl: page.url(),
  lockStateAttribute: await page.locator('.app').getAttribute('data-lock-state'),
  runtimeLifecycle: await page.locator('.app').getAttribute('data-runtime-lifecycle'),
  serviceWorkerControlled: await page.evaluate(() => Boolean(navigator.serviceWorker?.controller)),
  caches: await page.evaluate(async () => (await caches.keys?.()) ?? []),
  mainScripts: await page.evaluate(() =>
    Array.from(document.querySelectorAll('script[src]')).map((script) => script.src.split('/').pop()),
  ),
};
if (report.version.lockStateAttribute === null) report.version.note = 'NONE: the deployed bundle predates FIX-07';
await shot('02-live-demo-launched');

// 2–4. Scenarios 1 → 3.
for (const [index, id] of ['M01', 'M02', 'M03'].entries()) {
  await sendScenario(id);
  const current = await state();
  report.steps.push({ step: `scenario-${index + 1}`, scenario: id, ...current });
  await shot(`0${index + 3}-live-${id.toLowerCase()}`);
}

// 5. Open the file the tools generated (chart SVG from a CSV run) — run M04 first
//    so a generated artifact exists, then open a workspace file.
await sendScenario('M04');
report.steps.push({ step: 'scenario-4-pre', scenario: 'M04', ...(await state()) });

const fileNames = await page.getByTestId('file-row').allTextContents();
report.workspaceFiles = fileNames.map((name) => name.replace(/\s+/g, ' ').trim());
let generated = page.getByTestId('file-row').filter({ hasText: '.svg' }).first();
if (!(await generated.count())) generated = page.getByTestId('file-row').filter({ hasText: 'sales-demo.csv' }).first();
await generated.waitFor({ timeout: 30_000 });
await generated.getByTestId('file-open').click();
await page.getByTestId('file-viewer').waitFor({ timeout: 20_000 });
report.fileViewer = {
  path: await page.getByTestId('file-viewer-path').textContent(),
  kind: (await page.getByTestId('file-viewer-svg').count()) ? 'svg' : (await page.getByTestId('file-viewer-table').count()) ? 'table' : 'other',
  downloadEnabled: await page.getByTestId('file-viewer-download').isEnabled(),
};
await shot('06-live-generated-file-open');

// 6. Close the viewer.
await page.getByTestId('file-viewer-close').click();
await page.getByTestId('composer-input').waitFor();
report.viewerClosed = (await page.getByTestId('file-viewer').count()) === 0;
await shot('07-live-viewer-closed');

// 7. Scenario 4 (as a fifth run in the same session: the turn-scope guard must not fire).
await sendScenario('M02');
report.steps.push({ step: 'scenario-4', scenario: 'M02 (repeat in the same session)', ...(await state()) });
await page.getByTestId('tab-tools').click();
const rows = page.locator('.tool-trace li');
report.toolTrace = { rows: await rows.count(), errors: await page.locator('.tool-trace li.is-error').count() };
await shot('08-live-final-run');

// 8. Service worker: a reload must serve the same (new) build, not a stale cache.
await page.reload({ waitUntil: 'domcontentloaded' });
await page.getByTestId('mock-banner').waitFor({ timeout: 60_000 });
await sleep(1500);
report.afterReload = {
  controlled: await page.evaluate(() => Boolean(navigator.serviceWorker?.controller)),
  lifecycle: await page.locator('.app').getAttribute('data-runtime-lifecycle'),
  lockState: await page.locator('.app').getAttribute('data-lock-state'),
  restoredMessages: (await state()).messages,
};
await shot('09-live-after-reload');

report.consoleErrors = consoleErrors;
report.finishedAt = new Date().toISOString();
await writeFile('docs/qa/hf01-live.json', `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2).slice(0, 3000));
await browser.close();
