/**
 * Renders the two QA charts required by the work order (task success rate and
 * latency distribution) from `gate-c.json`, as PNG files in the evidence folder.
 * SVG is generated inline and rasterised with the Chromium already used by the
 * QA run, so no extra dependency is added to the product.
 */
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.env.LIVE_OUT ?? 'docs/qa/nvidia-live';
const CHARTS = join(OUT, 'charts');
await mkdir(CHARTS, { recursive: true });

const gateC = JSON.parse(await readFile(join(OUT, 'gate-c.json'), 'utf8'));
const summary = gateC.summary;
const rows = gateC.rows;

const W = 960;
const H = 520;
const PAD = { left: 64, right: 32, top: 56, bottom: 96 };
const COLORS = { pass: '#8B6CE8', fail: '#F2708F', grid: '#2A3346', text: '#E8ECF5', muted: '#9AA7BF', accent: '#22D3EE' };

function esc(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function frame(title, subtitle, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Inter, 'Noto Sans KR', system-ui, sans-serif">
  <rect width="${W}" height="${H}" fill="#111726"/>
  <text x="${PAD.left}" y="34" fill="${COLORS.text}" font-size="20" font-weight="600">${esc(title)}</text>
  <text x="${PAD.left}" y="${H - 18}" fill="${COLORS.muted}" font-size="12">${esc(subtitle)}</text>
  ${body}
</svg>`;
}

// ---- Chart 1: task success rate by category (grouped bars) + overall line
const categories = Object.keys(summary.byCategory);
const chartW = W - PAD.left - PAD.right;
const chartH = H - PAD.top - PAD.bottom;
const baseline = PAD.top + chartH;
const groupW = chartW / Math.max(1, categories.length);
const bars = categories
  .map((category, index) => {
    const group = summary.byCategory[category];
    const rate = group.tasks ? group.success / group.tasks : 0;
    const height = rate * chartH;
    const x = PAD.left + index * groupW + groupW * 0.18;
    const width = groupW * 0.64;
    return `
    <rect x="${x.toFixed(1)}" y="${(baseline - height).toFixed(1)}" width="${width.toFixed(1)}" height="${Math.max(2, height).toFixed(1)}" rx="4" fill="${COLORS.pass}" opacity="0.85"/>
    <rect x="${x.toFixed(1)}" y="${(baseline - chartH).toFixed(1)}" width="${width.toFixed(1)}" height="${chartH}" fill="none" stroke="${COLORS.grid}" stroke-dasharray="3 4" rx="4"/>
    <text x="${(x + width / 2).toFixed(1)}" y="${(baseline - height - 8).toFixed(1)}" fill="${COLORS.text}" font-size="12" text-anchor="middle">${group.success}/${group.tasks}</text>
    <text x="${(x + width / 2).toFixed(1)}" y="${baseline + 20}" fill="${COLORS.muted}" font-size="11" text-anchor="middle">${esc(category)}</text>
    <text x="${(x + width / 2).toFixed(1)}" y="${baseline + 36}" fill="${COLORS.muted}" font-size="10" text-anchor="middle">p50 ${group.p50 ?? '-'}ms</text>`;
  })
  .join('');
const overallY = baseline - (summary.successRate / 100) * chartH;
const successChart = frame(
  'Gate C · Task success rate (30-task dataset, live model)',
  `Overall ${summary.success}/${summary.tasks} = ${summary.successRate}% · criteria-based · strict fixture match ${summary.strictHit}/${summary.tasks} · model ${gateC.provider.model}`,
  `
  ${[0, 25, 50, 75, 100]
    .map((value) => {
      const y = baseline - (value / 100) * chartH;
      return `<line x1="${PAD.left}" y1="${y}" x2="${W - PAD.right}" y2="${y}" stroke="${COLORS.grid}"/>
      <text x="${PAD.left - 10}" y="${y + 4}" fill="${COLORS.muted}" font-size="11" text-anchor="end">${value}%</text>`;
    })
    .join('')}
  ${bars}
  <line x1="${PAD.left}" y1="${overallY}" x2="${W - PAD.right}" y2="${overallY}" stroke="${COLORS.accent}" stroke-width="2" stroke-dasharray="6 4"/>
  <text x="${W - PAD.right}" y="${overallY - 8}" fill="${COLORS.accent}" font-size="12" text-anchor="end">overall ${summary.successRate}%</text>`,
);

// ---- Chart 2: latency distribution (histogram of end-to-end latency)
const latencies = rows.map((row) => row.latency_ms).filter((value) => Number.isFinite(value));
const max = Math.max(...latencies, 1000);
const bucketCount = 10;
const bucketSize = Math.ceil(max / bucketCount / 100) * 100;
function bucketLabel(index) {
  const from = index * bucketSize;
  const to = from + bucketSize;
  return `${(from / 1000).toFixed(1)}–${(to / 1000).toFixed(1)}s`;
}
const buckets = Array.from({ length: bucketCount }, () => 0);
for (const value of latencies) {
  const index = Math.min(bucketCount - 1, Math.floor(value / bucketSize));
  buckets[index] += 1;
}
const maxCount = Math.max(...buckets, 1);
const barW = chartW / bucketCount;
const histogram = buckets
  .map((count, index) => {
    const height = (count / maxCount) * (chartH - 20);
    const x = PAD.left + index * barW + barW * 0.14;
    const width = barW * 0.72;
    return `
    <rect x="${x.toFixed(1)}" y="${(baseline - height).toFixed(1)}" width="${width.toFixed(1)}" height="${Math.max(1, height).toFixed(1)}" rx="3" fill="${COLORS.pass}" opacity="0.8"/>
    <text x="${(x + width / 2).toFixed(1)}" y="${(baseline - height - 6).toFixed(1)}" fill="${COLORS.text}" font-size="11" text-anchor="middle">${count || ''}</text>
    <text x="${(x + width / 2).toFixed(1)}" y="${baseline + 18}" fill="${COLORS.muted}" font-size="10" text-anchor="middle">${bucketLabel(index)}</text>`;
  })
  .join('');
function marker(value, label, color) {
  if (!Number.isFinite(value)) return '';
  const x = PAD.left + Math.min(1, value / (bucketSize * bucketCount)) * chartW;
  return `<line x1="${x.toFixed(1)}" y1="${PAD.top}" x2="${x.toFixed(1)}" y2="${baseline}" stroke="${color}" stroke-width="2" stroke-dasharray="5 4"/>
  <text x="${(x + 6).toFixed(1)}" y="${PAD.top + 14}" fill="${color}" font-size="12">${label} ${(value / 1000).toFixed(2)}s</text>`;
}
const latencyChart = frame(
  'Gate C · End-to-end latency distribution (live model)',
  `${latencies.length} runs · P50 ${(summary.latency.p50 / 1000).toFixed(2)}s · P95 ${(summary.latency.p95 / 1000).toFixed(2)}s · TTFT P50 ${(summary.ttft.p50 / 1000).toFixed(2)}s · tool-using agent turns, proxy-assisted`,
  `
  ${[0, 0.25, 0.5, 0.75, 1]
    .map((fraction) => {
      const y = baseline - fraction * (chartH - 20);
      return `<line x1="${PAD.left}" y1="${y}" x2="${W - PAD.right}" y2="${y}" stroke="${COLORS.grid}"/>
      <text x="${PAD.left - 10}" y="${y + 4}" fill="${COLORS.muted}" font-size="11" text-anchor="end">${Math.round(maxCount * fraction)}</text>`;
    })
    .join('')}
  ${histogram}
  ${marker(summary.latency.p50, 'P50', COLORS.accent)}
  ${marker(summary.latency.p95, 'P95', COLORS.fail)}
  <text x="${PAD.left}" y="${PAD.top - 14}" fill="${COLORS.muted}" font-size="11">runs per latency bucket</text>`,
);

await writeFile(join(CHARTS, 'task-success-rate.svg'), successChart);
await writeFile(join(CHARTS, 'latency-distribution.svg'), latencyChart);

const launchOptions = { args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] };
if (process.env.CHROMIUM_EXECUTABLE && existsSync(process.env.CHROMIUM_EXECUTABLE)) {
  launchOptions.executablePath = process.env.CHROMIUM_EXECUTABLE;
}
const browser = await chromium.launch(launchOptions);
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
for (const [name, svg] of [
  ['task-success-rate', successChart],
  ['latency-distribution', latencyChart],
]) {
  // setContent keeps the raster step independent of the file:// rules some
  // sandboxes apply, and the element screenshot is exactly the SVG box.
  await page.setContent(`<!doctype html><html><body style="margin:0;background:#111726">${svg}</body></html>`, { waitUntil: 'load' });
  const target = page.locator('svg');
  await target.screenshot({ path: join(CHARTS, `${name}.png`) });
}
await browser.close();
console.log(`[charts] wrote ${CHARTS}/task-success-rate.png and ${CHARTS}/latency-distribution.png`);
