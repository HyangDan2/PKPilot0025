/**
 * Local production smoke test: serves dist/ under /PKPilot0025/ and loads every
 * published route in Chromium, capturing console errors and screenshots.
 * Used during development and as the local half of QA-07 (the deployed half
 * needs the GitHub Pages URL).
 */
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { CHROMIUM_EXECUTABLE, LAUNCH_ARGS } from './browser-env.mjs';
import { startStaticServer } from './static-server.mjs';

const server = await startStaticServer({ root: 'dist', port: 4276 });
const browser = await chromium.launch({ executablePath: CHROMIUM_EXECUTABLE, args: LAUNCH_ARGS });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const routes = ['', 'app/', 'docs/', 'report/', 'qa/', 'benchmark/', 'does-not-exist'];
const results = [];
await mkdir('browser/smoke', { recursive: true });

for (const route of routes) {
  const page = await context.newPage();
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  const response = await page.goto(`${server.url}${route}`, { waitUntil: 'networkidle', timeout: 30000 }).catch((error) => ({ error }));
  const status = response && 'status' in response ? response.status() : 0;
  const title = await page.title();
  const name = route ? route.replace(/\/$/, '') : 'landing';
  await page.screenshot({ path: `browser/smoke/${name}.png`, fullPage: false });
  results.push({ route: `/${route}`, status, title, errors });
  await page.close();
}

await browser.close();
await server.close();
await writeFile('docs/qa/local-smoke.json', JSON.stringify({ generatedAt: new Date().toISOString(), base: server.base, results }, null, 2));
for (const result of results) console.log(`${result.status} ${result.route} ${result.title} errors=${result.errors.length}`);
const failed = results.some((result) => (result.route.includes('does-not-exist') ? result.status !== 404 : result.status !== 200) || result.errors.length);
process.exit(failed ? 1 : 0);
