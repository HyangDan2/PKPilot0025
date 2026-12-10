#!/usr/bin/env node
/**
 * WO-BNA-HF01 · Reproduction harness (UAT-01 / UAT-02 / UAT-03 / FIX-07 lock).
 *
 * Runs the real application (built `dist`) in Chromium, drives the Mock Mode
 * demo exactly as a reviewer would, and records the observable state after
 * every step: runtime status, console errors, checkpoint id, workspace lock,
 * button enabled state.
 *
 * Usage: node scripts/hf01-repro.mjs <outDir> <label>
 *   e.g. node scripts/hf01-repro.mjs /workspace/downloads/pkpilot0025-hf01 before
 */
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = '1';
process.env.LD_LIBRARY_PATH = [
  '/workspace/.libs',
  '/workspace/.libs/usr/lib/x86_64-linux-gnu',
  process.env.LD_LIBRARY_PATH,
]
  .filter(Boolean)
  .join(':');

const CHROMIUM = [
  '/workspace/.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell',
  '/workspace/.cache/ms-playwright/chromium_headless_shell-1194/chrome-linux/headless_shell',
].find((p) => {
  try {
    return require('node:fs').existsSync(p);
  } catch {
    return false;
  }
});
const BASE = 'http://127.0.0.1:4173/PKPilot0025/';

const outDir = process.argv[2] ?? '/workspace/downloads/pkpilot0025-hf01';
const label = process.argv[3] ?? 'before';
const shots = path.join(outDir, label);

const MOCK_SETTINGS = {
  version: 1,
  theme: 'dark',
  locale: 'en',
  onboardingDone: true,
  tutorialDone: true,
  mode: 'mock',
  providers: [],
  runtime: {
    maxIterations: 6,
    runTimeoutMs: 120000,
    toolTimeoutMs: 15000,
    autoApproveReads: true,
    allowlist: [],
  },
  ui: { sidebarCollapsed: false, inspectorCollapsed: false, sidebarWidth: 272, inspectorWidth: 372 },
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function startServer() {
  const server = spawn('node', ['scripts/serve.mjs', 'dist', '4173', '/PKPilot0025/'], {
    cwd: process.cwd(),
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i += 1) {
    try {
      const response = await fetch(BASE);
      if (response.ok) return server;
    } catch {
      /* not up yet */
    }
    await sleep(150);
  }
  server.kill();
  throw new Error('static server did not start');
}

async function readLock(page) {
  return page.evaluate(async () => {
    const locks = navigator.locks;
    if (!locks?.query) return { supported: false };
    const snapshot = await locks.query();
    return {
      supported: true,
      held: snapshot.held.map((l) => l.name),
      pending: snapshot.pending.map((l) => l.name),
    };
  });
}

async function measure(page, name) {
  const badge = page.getByTestId('readonly-badge');
  const readonly = (await badge.count()) > 0;
  const lockBanner = page.getByTestId('lock-banner');
  const lockBannerVisible = (await lockBanner.count()) > 0;
  const composer = page.getByTestId('composer-input');
  const composerDisabled = await composer.isDisabled().catch(() => null);
  const send = page.getByTestId('send-button');
  const sendDisabled = await send.isDisabled().catch(() => null);
  await page.getByTestId('tab-state').click().catch(() => {});
  await sleep(120);
  const stateJson = await page.evaluate(() => {
    const view = document.querySelector('.state-view');
    const text = view?.textContent ?? '';
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  });
  await page.getByTestId('tab-tools').click().catch(() => {});
  await sleep(120);
  const trace = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('.tool-trace li'));
    return rows.map((row) => ({
      text: (row.textContent ?? '').replace(/\s+/g, ' ').slice(0, 140),
      error: row.classList.contains('is-error'),
    }));
  });
  const lastAssistant = await page
    .locator('.message-assistant .markdown')
    .last()
    .textContent()
    .catch(() => null);
  const lock = await readLock(page);
  const appLockState = await page.evaluate(() => document.querySelector('.app')?.getAttribute('data-lock-state') ?? null);
  return {
    step: name,
    runtimeStatus: stateJson?.status ?? null,
    turnId: stateJson?.turnId ?? null,
    messages: stateJson?.messages ?? null,
    readonlyBadge: readonly,
    lockBannerVisible,
    appLockState,
    composerDisabled,
    sendDisabled,
    checkpointId: stateJson?.checkpoint?.checkpointId ?? null,
    lock,
    toolTrace: trace,
    toolErrors: trace.filter((t) => t.error).length,
    lastAssistant: (lastAssistant ?? '').slice(0, 400),
  };
}

async function boot(page, settings = MOCK_SETTINGS) {
  await page.context().addInitScript((value) => {
    localStorage.setItem('runa.settings.v1', JSON.stringify(value));
  }, settings);
  await page.goto(`${BASE}app/?mode=mock`);
  await page.getByTestId('mock-banner').waitFor({ state: 'visible', timeout: 30000 });
  await page.getByTestId('composer-input').waitFor({ state: 'visible' });
}

async function sendScenario(page, id, { stateTab = true } = {}) {
  await page.getByTestId('scenario-select').selectOption(id);
  await page.getByTestId('use-sample-prompt').click();
  const input = page.getByTestId('composer-input');
  await input.waitFor({ state: 'visible' });
  for (let i = 0; i < 40 && (await input.inputValue()) === ''; i += 1) await sleep(50);
  await page.getByTestId('send-button').click();
  await page.getByTestId('stop-button').waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
  await page.getByTestId('stop-button').waitFor({ state: 'detached', timeout: 90000 }).catch(() => {});
  await sleep(400);
  if (stateTab) {
    await page.getByTestId('tab-state').click().catch(() => {});
    await sleep(120);
  }
}

/** DOM overlap detector for the mock control bar. */
async function barGeometry(page) {
  return page.evaluate(() => {
    const bar = document.querySelector('[data-testid="mock-bar"]');
    if (!bar) return null;
    const box = bar.getBoundingClientRect();
    const items = Array.from(bar.querySelectorAll('*'))
      .filter((el) => el.children.length === 0 && (el.textContent ?? '').trim().length > 0)
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          tag: el.tagName.toLowerCase(),
          cls: el.className?.toString().slice(0, 60),
          text: (el.textContent ?? '').trim().slice(0, 40),
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
          visible: rect.width > 0 && rect.height > 0,
          clipped: rect.right > box.right + 1 || rect.left < box.left - 1,
        };
      })
      .filter((item) => item.visible);
    const overlaps = [];
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        if (a.text === b.text && a.x === b.x && a.y === b.y) continue; // nested duplicates
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (overlapX > 2 && overlapY > 2) overlaps.push({ a: a.text, b: b.text, overlapX, overlapY });
      }
    }
    const doc = document.documentElement;
    return {
      barHeight: Math.round(box.height),
      items,
      overlaps,
      clipped: items.filter((item) => item.clipped).map((item) => item.text),
      horizontalScroll: doc.scrollWidth - doc.clientWidth,
    };
  });
}

async function main() {
  await mkdir(shots, { recursive: true });
  const server = await startServer();
  const browser = await chromium.launch({
    executablePath: CHROMIUM,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 300));
  });
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`.slice(0, 300)));

  const report = { label, startedAt: new Date().toISOString(), steps: [], consoleErrors };
  await boot(page);
  report.steps.push(await measure(page, 'boot'));
  await page.screenshot({ path: path.join(shots, '00-boot.png'), fullPage: false });

  for (const id of ['M01', 'M02', 'M03', 'M04']) {
    await sendScenario(page, id);
    report.steps.push(await measure(page, id));
    await page.screenshot({ path: path.join(shots, `10-${id}.png`) });
  }

  // UAT-03: clicking a workspace file name.
  await page.getByTestId('tab-tools').click().catch(() => {});
  const fileRow = page.getByTestId('file-row').filter({ hasText: 'sales-demo.csv' }).first();
  await fileRow.locator('.file-name').click().catch(() => {});
  await sleep(400);
  report.fileClick = await page.evaluate(() => ({
    hasViewer: Boolean(document.querySelector('[data-testid="file-viewer"], .file-viewer')),
    centerText: (document.querySelector('.main-column')?.textContent ?? '').slice(0, 260),
    chatVisible: Boolean(document.querySelector('.message-list')),
  }));
  await page.screenshot({ path: path.join(shots, '20-file-click.png') });
  // Return to the chat tab (the viewer is a tab, not a modal).
  if (report.fileClick.hasViewer) {
    await page.getByTestId('tab-chat').click().catch(() => {});
    await sleep(250);
  }

  // UAT-02: re-run the same scenario in the same session (turn 2 and 3).
  for (const round of [2, 3]) {
    await sendScenario(page, 'M02');
    report.steps.push({ ...(await measure(page, `M02-rerun-${round}`)), round });
    await page.screenshot({ path: path.join(shots, `30-M02-rerun-${round}.png`) });
  }

  // UAT-02: a new session, then the same scenario once more.
  await page.getByTestId('new-session').click();
  await sleep(600);
  report.steps.push(await measure(page, 'new-session'));
  await sendScenario(page, 'M02');
  report.steps.push(await measure(page, 'M02-new-session'));
  await page.screenshot({ path: path.join(shots, '40-M02-new-session.png') });

  // FIX-07: lock behaviour in a single tab, then with a second tab.
  report.lock = { single: await readLock(page) };
  const second = await context.newPage();
  second.on('pageerror', (error) => consoleErrors.push(`tab2 pageerror: ${error.message}`.slice(0, 300)));
  await second.goto(`${BASE}app/?mode=mock`);
  await second.getByTestId('composer-input').waitFor({ state: 'visible', timeout: 30000 });
  await sleep(800);
  report.lock.tab2 = await readLock(second);
  report.lock.tab1WhileTab2Open = await measure(second, 'tab2-open-tab1');
  await second.bringToFront();
  await second.screenshot({ path: path.join(shots, '50-tab2-contended.png') });
  await second.close();
  await sleep(1200);
  report.lock.tab1AfterTab2Close = await measure(page, 'tab1-after-tab2-close');
  await page.bringToFront();
  await page.screenshot({ path: path.join(shots, '51-tab1-after-tab2-close.png') });

  // Responsive geometry: sidebar drag to shrink the chat column, plus the
  // 280/320/400/480/600/720/960 chat container widths.
  report.responsive = [];
  for (const width of [280, 320, 400, 480, 600, 720, 960]) {
    const sidebar = width >= 720 ? 272 : width >= 480 ? 240 : 200;
    await page.setViewportSize({ width: Math.min(1600, width + sidebar + 372 + 40), height: 900 });
    await sleep(350);
    const geometry = await barGeometry(page);
    const chatWidth = await page.evaluate(() => Math.round(document.querySelector('.main-column')?.getBoundingClientRect().width ?? 0));
    report.responsive.push({ requested: width, chatWidth, geometry });
    if ([320, 480, 720].includes(width)) {
      await page.screenshot({ path: path.join(shots, `60-responsive-${width}.png`) });
    }
  }

  await writeFile(path.join(outDir, `${label}-repro.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ok: true, steps: report.steps.map((s) => ({ step: s.step, status: s.runtimeStatus, toolErrors: s.toolErrors, readonly: s.readonlyBadge, checkpoint: s.checkpointId })), lock: report.lock.single, fileClick: report.fileClick, consoleErrors: consoleErrors.length }, null, 2));
  await browser.close();
  server.kill();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
