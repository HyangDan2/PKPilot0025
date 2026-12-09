/**
 * Deployed smoke test (QA-07 / S20). Run after GitHub Pages is live:
 *   node scripts/smoke-deployed.mjs https://hyangdan2.github.io/PKPilot0025/
 */
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { CHROMIUM_EXECUTABLE, LAUNCH_ARGS } from './browser-env.mjs';

const base = (process.argv[2] ?? 'https://hyangdan2.github.io/PKPilot0025/').replace(/\/?$/, '/');
const routes = ['', 'app/', 'docs/', 'report/', 'qa/', 'benchmark/'];
const browser = await chromium.launch({ executablePath: CHROMIUM_EXECUTABLE, args: LAUNCH_ARGS });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const results = [];
await mkdir('docs/qa', { recursive: true });

for (const route of routes) {
  const page = await context.newPage();
  const errors = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(error.message));
  const response = await page.goto(`${base}${route}`, { waitUntil: 'networkidle', timeout: 60_000 }).catch((error) => ({ error }));
  const status = response && 'status' in response ? response.status() : 0;
  const title = await page.title().catch(() => '');
  results.push({ route: `/${route}`, status, title, errors });
  await page.close();
}

const missing = await context.newPage();
const notFound = await missing.goto(`${base}does-not-exist`, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => null);
results.push({ route: '/does-not-exist', status: notFound?.status() ?? 0, title: await missing.title().catch(() => ''), errors: [] });

await browser.close();
const output = { generatedAt: new Date().toISOString(), base, results, pass: results.every((item) => (item.route === '/does-not-exist' ? item.status === 404 : item.status === 200 && item.errors.length === 0)) };
await writeFile('docs/qa/deployed-smoke.json', JSON.stringify(output, null, 2));
for (const item of results) console.log(`${item.status} ${item.route} ${item.title} errors=${item.errors.length}`);
process.exit(output.pass ? 0 : 1);
