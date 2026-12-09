/**
 * Browser benchmark and performance measurement on the production build.
 *
 * Group A "fixture pipeline": 30 dataset tasks executed through the real graph,
 * tools, IndexedDB workspace and UI, with a deterministic OpenAI-compatible
 * fixture model. It measures the runtime, not model intelligence.
 * Real-model numbers live in docs/qa/real-llm*.json and are never merged here.
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CHROMIUM_EXECUTABLE, LAUNCH_ARGS } from './browser-env.mjs';
import { startStaticServer } from './static-server.mjs';

const dataset = JSON.parse(await readFile('benchmark/dataset.json', 'utf8'));
const mock = spawn('node', ['scripts/mock-provider.mjs', '4280', '4281'], { stdio: 'inherit' });
for (let attempt = 0; attempt < 40; attempt += 1) {
  try {
    const response = await fetch('http://127.0.0.1:4280/v1/models');
    if (response.ok) break;
  } catch {
    // not up yet
  }
  await new Promise((resolve) => setTimeout(resolve, 200));
}
const server = await startStaticServer({ root: 'dist', port: 4290 });
const browser = await chromium.launch({ executablePath: CHROMIUM_EXECUTABLE, args: LAUNCH_ARGS });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });

const settings = {
  version: 1,
  theme: 'dark',
  locale: 'en',
  onboardingDone: true,
  tutorialDone: true,
  providers: [{ id: 'bench', name: 'Benchmark fixture', baseUrl: 'http://127.0.0.1:4280/v1', modelId: 'mock-model-1', models: ['mock-model-1'], createdAt: 1 }],
  activeProviderId: 'bench',
  runtime: { maxIterations: 6, runTimeoutMs: 120000, toolTimeoutMs: 15000, autoApproveReads: true, allowlist: [] },
  ui: { sidebarCollapsed: false, inspectorCollapsed: false, sidebarWidth: 272, inspectorWidth: 372 },
};
await context.addInitScript((value) => localStorage.setItem('runa.settings.v1', JSON.stringify(value)), settings);

const page = await context.newPage();
const started = Date.now();
await page.goto(`${server.url}app/`, { waitUntil: 'networkidle' });
await page.getByTestId('open-settings').click();
await page.getByRole('button', { name: 'AI Provider', exact: true }).click();
await page.getByTestId('provider-key').fill('test-key-valid');
await page.getByTestId('provider-save').click();
await page.keyboard.press('Escape');

async function readMetric(name) {
  const locator = page.locator(`[data-metric="${name}"]`);
  const value = await locator.getAttribute('data-ms');
  if (value !== null && value !== '') return Number(value);
  const text = (await locator.innerText()).trim();
  return parseDuration(text);
}

function parseDuration(text) {
  const match = text.match(/([\d.]+)\s*(ms|s|m)/);
  if (!match) return NaN;
  const value = Number(match[1]);
  if (match[2] === 's') return value * 1000;
  if (match[2] === 'm') return value * 60_000;
  return value;
}

async function waitForAnswer(expect, timeout = 10_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const last = page.locator('.message-assistant .markdown').last();
    if ((await last.count()) && (await last.innerText().catch(() => '')).includes(expect)) return true;
    await page.waitForTimeout(60);
  }
  return false;
}

const results = [];
const toolLatencies = [];
for (const task of dataset) {
  await page.getByTestId('new-session').first().click();
  await page.waitForTimeout(150);
  const input = page.getByTestId('composer-input');
  await input.fill(task.prompt);
  for (let attempt = 0; attempt < 40 && (await input.inputValue()) !== task.prompt; attempt += 1) await page.waitForTimeout(25);
  const before = await page.locator('.message-assistant').count();
  const at = Date.now();
  await page.getByTestId('send-button').click();
  await page.waitForFunction((count) => document.querySelectorAll('.message-assistant').length > count || document.querySelector('.message-error'), before, { timeout: 10_000 }).catch(() => undefined);
  const success = await waitForAnswer(task.expect);
  await page.waitForFunction(() => !document.querySelector('[data-testid="stop-button"]'), null, { timeout: 10_000 }).catch(() => undefined);
  const latencyMs = Date.now() - at;
  const tokens = Number(await page.locator('[data-metric="tokens"]').innerText().catch(() => '0'));
  const iterations = Number(await page.locator('[data-metric="iterations"]').innerText().catch(() => '0'));
  const ttft = await readMetric('ttft').catch(() => null);
  await page.getByTestId('tab-tools').click().catch(() => undefined);
  const times = await page.locator('.tool-trace-time').evaluateAll((nodes) => nodes.map((node) => node.textContent ?? '')).catch(() => []);
  toolLatencies.push(...times.map(parseDuration).filter((value) => Number.isFinite(value)));
  await page.getByTestId('tab-graph').click().catch(() => undefined);
  results.push({ taskId: task.id, category: task.category, success, latencyMs, ttftMs: ttft, iterations, tokens, expectedTools: task.plan.length });
  console.log(task.id, success, latencyMs, 'ms', 'tools', times.length);
}

// Latency samples: repeat a single-call task 10 times in fresh sessions.
const samples = [];
for (let index = 0; index < 10; index += 1) {
  await page.getByTestId('new-session').first().click();
  await page.waitForTimeout(120);
  const input = page.getByTestId('composer-input');
  await input.fill('[[B01]] repeat for latency');
  for (let attempt = 0; attempt < 40 && (await input.inputValue()) !== '[[B01]] repeat for latency'; attempt += 1) await page.waitForTimeout(20);
  await page.getByTestId('send-button').click();
  await page.locator('.message-assistant').last().waitFor({ timeout: 10_000 }).catch(() => undefined);
  await waitForAnswer('1472');
  await page.waitForFunction(() => !document.querySelector('[data-testid="stop-button"]'), null, { timeout: 10_000 }).catch(() => undefined);
  samples.push({
    ttft: await readMetric('ttft'),
    total: await readMetric('latency'),
    iterations: Number(await page.locator('[data-metric="iterations"]').innerText()),
    tokens: Number(await page.locator('[data-metric="tokens"]').innerText()),
  });
}

await page.getByTestId('tab-tools').click();

await page.getByTestId('tab-checkpoint').click();
const saveMs = parseDuration(await page.getByTestId('checkpoint-save-ms').innerText());
const loadedMessages = await page.locator('.message-assistant').count();
const restoreStart = Date.now();
await page.reload();
await page.waitForFunction((count) => document.querySelectorAll('.message-assistant').length >= count, loadedMessages, { timeout: 30_000 }).catch(() => undefined);
const restoreWallMs = Date.now() - restoreStart;
await page.getByTestId('tab-checkpoint').click();
const restoreMsRaw = parseDuration(await page.getByTestId('checkpoint-restore-ms').innerText());
const restoreMs = Number.isFinite(restoreMsRaw) ? restoreMsRaw : null;

const memory = await page.evaluate(() => {
  const nav = performance.getEntriesByType('navigation')[0];
  const paint = performance.getEntriesByType('paint');
  return {
    usedJSHeapMB: performance.memory ? Number((performance.memory.usedJSHeapSize / 1048576).toFixed(2)) : null,
    jsHeapLimitMB: performance.memory ? Number((performance.memory.jsHeapSizeLimit / 1048576).toFixed(2)) : null,
    domInteractiveMs: nav ? Math.round(nav.domInteractive) : null,
    domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
    loadEventMs: nav ? Math.round(nav.loadEventEnd) : null,
    firstPaintMs: paint.find((entry) => entry.name === 'first-paint')?.startTime ?? null,
    firstContentfulPaintMs: paint.find((entry) => entry.name === 'first-contentful-paint')?.startTime ?? null,
    transferKB: nav ? Math.round(nav.transferSize / 1024) : null,
  };
});

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

const assets = [];
for (const file of await readdir('dist/assets')) {
  const info = await stat(join('dist/assets', file));
  assets.push({ file: `assets/${file}`, rawBytes: info.size });
}
for (const file of ['index.html', 'app/index.html', 'report/index.html', 'qa/index.html', 'benchmark/index.html', 'docs/index.html']) {
  const info = await stat(join('dist', file));
  assets.push({ file, rawBytes: info.size });
}
const gzipSizes = {};
for (const asset of assets.filter((item) => item.file.endsWith('.js'))) {
  const info = await stat(join('dist', asset.file));
  gzipSizes[asset.file] = info.size;
}

const output = {
  generatedAt: new Date().toISOString(),
  mode: 'fixture pipeline (deterministic OpenAI-compatible server, model mock-model-1)',
  disclaimer: 'This benchmark measures the graph, tools, storage and UI. It is not a measure of model intelligence. Real-model results are in docs/qa/real-llm.json and docs/qa/real-llm-workspace.json.',
  implementation: 'official @langchain/langgraph 1.7.7 · React 19 · Vite 7 · Chromium',
  environment: {
    browser: await page.evaluate(() => navigator.userAgent),
    viewport: '1440x900',
    node: process.version,
    runDurationMs: Date.now() - started,
  },
  dataset: { tasks: dataset.length, categories: [...new Set(dataset.map((task) => task.category))] },
  tasks: results,
  summary: {
    successRate: `${Math.round((results.filter((task) => task.success).length / results.length) * 1000) / 10}%`,
    success: results.filter((task) => task.success).length,
    failure: results.filter((task) => !task.success).length,
    latencyP50: percentile(results.map((task) => task.latencyMs), 50),
    latencyP95: percentile(results.map((task) => task.latencyMs), 95),
    byCategory: Object.fromEntries(
      [...new Set(results.map((task) => task.category))].map((category) => {
        const rows = results.filter((task) => task.category === category);
        return [category, { tasks: rows.length, success: rows.filter((task) => task.success).length, p50: percentile(rows.map((row) => row.latencyMs), 50) }];
      }),
    ),
  },
  latencySamples: {
    count: samples.length,
    ttftP50: percentile(samples.map((sample) => sample.ttft), 50),
    ttftP95: percentile(samples.map((sample) => sample.ttft), 95),
    totalP50: percentile(samples.map((sample) => sample.total), 50),
    totalP95: percentile(samples.map((sample) => sample.total), 95),
    samples,
  },
  toolLatency: {
    count: toolLatencies.length,
    p50: percentile(toolLatencies, 50),
    p95: percentile(toolLatencies, 95),
    samples: toolLatencies,
  },
  checkpoint: { saveMs, restoreMs, restoreWallMs, note: 'restoreMs is reported by the runtime around getState(); restoreWallMs includes a full page reload and repaint.' },
  memory,
  tokens: { perRunTotal: samples.at(-1)?.tokens ?? null, note: 'fixture usage is fixed by the mock provider; real token counts are recorded in the real-LLM evidence.' },
  assets,
  gzipBytes: gzipSizes,
};

await mkdir('docs/benchmarks', { recursive: true });
await writeFile('docs/benchmarks/benchmark_browser.json', JSON.stringify(output, null, 2));
console.log(JSON.stringify(output.summary, null, 2));
console.log('latency', output.latencySamples);
console.log('tool latency', output.toolLatency);
console.log('checkpoint', output.checkpoint);
console.log('memory', output.memory);
console.log('failures', results.filter((task) => !task.success));
await browser.close();
await server.close();
mock.kill();
