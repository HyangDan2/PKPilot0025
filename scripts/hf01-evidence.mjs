#!/usr/bin/env node
/**
 * WO-BNA-HF01 · Visual evidence capture (14 shots).
 *
 * Writes to the task download folder and to the repository evidence folder so
 * the report and the repo carry the same files.
 *
 *   node scripts/hf01-evidence.mjs [outDirA] [outDirB]
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdir, copyFile } from 'node:fs/promises';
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
const BASE = 'http://127.0.0.1:4173/PKPilot0025/';
const outA = process.argv[2] ?? '/workspace/downloads/pkpilot0025-hf01';
const outB = process.argv[3] ?? 'docs/screenshots/hf01';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SETTINGS = {
  version: 1,
  theme: 'dark',
  locale: 'en',
  onboardingDone: true,
  tutorialDone: true,
  mode: 'mock',
  providers: [],
  runtime: { maxIterations: 6, runTimeoutMs: 120_000, toolTimeoutMs: 15_000, autoApproveReads: true, allowlist: [] },
  ui: { sidebarCollapsed: false, inspectorCollapsed: false, sidebarWidth: 272, inspectorWidth: 372 },
};

const server = spawn('node', ['scripts/serve.mjs', 'dist', '4173', '/PKPilot0025/'], { stdio: 'ignore' });
for (let i = 0; i < 120; i += 1) {
  try {
    if ((await fetch(BASE)).ok) break;
  } catch {
    /* starting */
  }
  await sleep(150);
}
await mkdir(outA, { recursive: true });
await mkdir(outB, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROMIUM, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript((value) => localStorage.setItem('runa.settings.v1', JSON.stringify(value)), SETTINGS);

const page = await context.newPage();
let index = 0;
const shots = [];
async function shot(name, target = page) {
  index += 1;
  const file = `${String(index).padStart(2, '0')}-${name}.png`;
  const destination = path.join(outA, file);
  await target.screenshot({ path: destination });
  await copyFile(destination, path.join(outB, file));
  shots.push(file);
  return file;
}

async function sendScenario(target, id) {
  await target.getByTestId('scenario-select').selectOption(id);
  await target.getByTestId('use-sample-prompt').click();
  await target.getByTestId('send-button').click();
  await target.getByTestId('stop-button').waitFor({ state: 'detached', timeout: 90_000 });
  await sleep(500);
}

async function openFile(target, name) {
  const row = target.getByTestId('file-row').filter({ hasText: name }).first();
  await row.getByTestId('file-open').click();
  await target.getByTestId('file-viewer').waitFor({ timeout: 20_000 });
  await sleep(300);
}

await page.goto(`${BASE}app/?mode=mock`);
await page.getByTestId('mock-bar').waitFor();
await sleep(800);
await shot('boot-mock-workspace');

for (const id of ['M01', 'M02', 'M03', 'M04']) await sendScenario(page, id);
await shot('golden-path-m01-m04');

await sendScenario(page, 'M02');
await page.getByTestId('tab-tools').click();
await shot('third-turn-rerun-tool-ok');

for (let run = 0; run < 26; run += 1) await sendScenario(page, 'M02');
await page.getByTestId('tab-tools').click();
await page.locator('.tool-trace li').last().scrollIntoViewIfNeeded();
await page.getByTestId('tab-state').click();
await shot('thirty-runs-completed');

await openFile(page, 'sales-demo.csv');
await shot('viewer-csv-table');
await page.getByTestId('file-viewer-close').click();
await openFile(page, 'demo.json');
await shot('viewer-json');
await page.getByTestId('file-viewer-close').click();
await openFile(page, 'demo-brief.md');
await shot('viewer-markdown');
await page.getByTestId('file-viewer-close').click();
const svgRow = page.getByTestId('file-row').filter({ hasText: '.svg' }).first();
await svgRow.getByTestId('file-open').click();
await page.getByTestId('file-viewer-svg').waitFor({ timeout: 20_000 });
await sleep(300);
await shot('viewer-svg-chart');
await page.getByTestId('file-viewer-close').click();

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
await page.locator('.files-section input[type="file"]').setInputFiles({ name: 'evidence-pixel.png', mimeType: 'image/png', buffer: png });
await page.getByTestId('file-row').filter({ hasText: 'evidence-pixel.png' }).first().waitFor();
await openFile(page, 'evidence-pixel.png');
await shot('viewer-image');
await page.getByTestId('file-viewer-close').click();

const hostile = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="80" onload="alert('xss')"><script>alert('xss')</script><rect width="240" height="80" fill="#c33"/><text x="12" y="46" fill="#fff" font-size="16">hostile.svg</text></svg>`;
await page.locator('.files-section input[type="file"]').setInputFiles({ name: 'hostile.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(hostile) });
await page.getByTestId('file-row').filter({ hasText: 'hostile.svg' }).first().waitFor();
await openFile(page, 'hostile.svg');
await page.getByTestId('tab-chat').click();
await page.getByTestId('tab-file').click();
await shot('viewer-sanitized-svg');
await page.getByTestId('file-viewer-close').click();

await page.evaluate(() => {
  const style = document.getElementById('hf01-width') ?? document.createElement('style');
  style.id = 'hf01-width';
  style.textContent = '.main-column { flex: none !important; width: 320px !important; }';
  document.head.appendChild(style);
});
await sleep(400);
await shot('control-bar-320-overflow');
await page.getByTestId('mock-overflow-toggle').click();
await shot('control-bar-overflow-menu');
await page.keyboard.press('Escape');
await page.evaluate(() => document.getElementById('hf01-width')?.remove());

// Two-tab lock evidence.
const second = await context.newPage();
await context.addInitScript((value) => localStorage.setItem('runa.settings.v1', JSON.stringify(value)), SETTINGS);
await second.goto(`${BASE}app/?mode=mock`);
await second.getByTestId('mock-bar').waitFor();
await second.locator('.app[data-lock-state="contended"]').waitFor({ timeout: 20_000 });
await sleep(500);
await shot('lock-contended-read-only', second);
await page.close();
await second.locator('.app[data-lock-state="held"]').waitFor({ timeout: 30_000 });
await sleep(700);
await shot('lock-recovered-automatic', second);

console.log(JSON.stringify({ shots }, null, 2));
await browser.close();
server.kill();
