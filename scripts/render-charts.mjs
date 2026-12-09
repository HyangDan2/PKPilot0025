/**
 * Extracts the ten data-driven chart SVGs from the built /charts/ page.
 * The SVG keeps a small style block so the HD2Lab tokens resolve when the file
 * is served on its own (dashboard <img>, docs, release package).
 */
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { CHROMIUM_EXECUTABLE, LAUNCH_ARGS } from './browser-env.mjs';
import { startStaticServer } from './static-server.mjs';

const server = await startStaticServer({ root: 'dist', port: 4292 });
const browser = await chromium.launch({ executablePath: CHROMIUM_EXECUTABLE, args: LAUNCH_ARGS });
const page = await browser.newPage({ viewport: { width: 960, height: 1400 }, deviceScaleFactor: 1 });
await page.goto(`${server.url}charts/`, { waitUntil: 'networkidle' });
await page.waitForTimeout(300);

const style = `<style>
:root{--ink:#1D192B;--body:#3F3A52;--muted:#68627A;--dim:#6F6880;--line:#E8E4F2;--panel-soft:#F4F1FC;--accent:#8B6CE8;--accent-text:#6B4CD6;--ok:#16A34A;--danger:#DC2626;--warn:#B45309;}
text{font-family:Arial,'Noto Sans KR',sans-serif}
</style>`;

await mkdir('docs/charts', { recursive: true });
await mkdir('public/charts', { recursive: true });
await mkdir('browser/charts', { recursive: true });
const results = [];
const sections = await page.locator('[data-chart]').all();
for (const section of sections) {
  const id = await section.getAttribute('data-chart');
  const svg = await section.locator('svg').first().evaluate((node, css) => {
    const clone = node.cloneNode(true);
    clone.insertAdjacentHTML('afterbegin', css);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    return clone.outerHTML;
  }, style).catch(() => null);
  if (!svg) {
    results.push({ id, ok: false, error: 'no svg rendered' });
    continue;
  }
  await writeFile(`docs/charts/${id}.svg`, svg);
  await writeFile(`public/charts/${id}.svg`, svg);
  await section.locator('svg').first().screenshot({ path: `browser/charts/${id}.png` }).catch(() => undefined);
  results.push({ id, ok: svg.includes('<svg'), bytes: svg.length, path: `docs/charts/${id}.svg` });
  console.log('PASS', id, svg.length);
}
await writeFile('docs/qa/charts.json', JSON.stringify({ generatedAt: new Date().toISOString(), source: 'dist/charts/ (React SVG renderer)', charts: results }, null, 2));
await browser.close();
await server.close();
process.exit(results.every((item) => item.ok) ? 0 : 1);
