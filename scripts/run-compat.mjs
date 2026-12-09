/**
 * BNA-01 browser compatibility runner.
 *
 * Builds the compatibility harness, serves the production bundle under the
 * same /PKPilot0025/ sub-path GitHub Pages uses, and runs it in real headless
 * Chromium / Firefox / WebKit. Results are written to docs/qa/.
 */
import { chromium, firefox, webkit } from 'playwright';
import { CHROMIUM_EXECUTABLE, FIREFOX_EXECUTABLE, WEBKIT_EXECUTABLE, LAUNCH_ARGS } from './browser-env.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { startStaticServer } from './static-server.mjs';

const BROWSERS = [
  { name: 'chromium', type: chromium },
  { name: 'firefox', type: firefox },
  { name: 'webkit', type: webkit },
];

const server = await startStaticServer({ root: 'dist-spike', port: 4275 });
const results = [];
let failed = false;

for (const { name, type } of BROWSERS) {
  const started = Date.now();
  let browser;
  try {
    const executablePath = name === 'chromium' ? CHROMIUM_EXECUTABLE : name === 'firefox' ? FIREFOX_EXECUTABLE : WEBKIT_EXECUTABLE;
    browser = await type.launch({ headless: true, executablePath, ...(name === 'chromium' ? { args: LAUNCH_ARGS } : {}) });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));
    await page.goto(`${server.url}spike/`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => Boolean(window.__COMPAT_RESULT__), undefined, { timeout: 90000 });
    const result = await page.evaluate(() => window.__COMPAT_RESULT__);
    results.push({
      browser: name,
      browserVersion: browser.version(),
      durationMs: Date.now() - started,
      consoleErrors,
      ...result,
      ok: result.ok && consoleErrors.length === 0,
    });
    if (!result.ok || consoleErrors.length) failed = true;
    console.log(`${name}: ${result.ok && !consoleErrors.length ? 'PASS' : 'FAIL'} (${result.checks.filter((c) => c.ok).length}/${result.checks.length} checks, ${Date.now() - started}ms)`);
    for (const check of result.checks.filter((c) => !c.ok)) console.log(`  FAIL ${check.id}: ${check.detail}`);
    for (const error of consoleErrors) console.log(`  console: ${error}`);
    await browser.close();
  } catch (error) {
    const message = String(error?.message ?? error);
    const blocked = /Host system is missing|Executable doesn't exist|browserType\.launch|Target page, context or browser has been closed|cannot open shared object|XPCOMGlueLoad/i.test(message);
    results.push({
      browser: name,
      ok: false,
      blocked,
      durationMs: Date.now() - started,
      error: message.split('\n').slice(0, 8).join('\n'),
    });
    failed = true;
    console.log(`${name}: ${blocked ? 'BLOCKED' : 'FAIL'} — ${message.split('\n')[0]}`);
    if (browser) await browser.close().catch(() => undefined);
  }
}

await server.close();
await mkdir('docs/qa', { recursive: true });
await writeFile(
  'docs/qa/bna-01-browser-compatibility.json',
  JSON.stringify(
    {
      requirement: 'BNA-01 Browser Compatibility Verification',
      generatedAt: new Date().toISOString(),
      bundle: 'dist-spike (production Vite build)',
      servedUnder: server.base,
      nodeVersion: process.version,
      results,
    },
    null,
    2,
  ),
);
console.log(`\nResults written to docs/qa/bna-01-browser-compatibility.json`);
process.exit(failed ? 1 : 0);
