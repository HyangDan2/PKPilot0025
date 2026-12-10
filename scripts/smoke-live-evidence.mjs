/**
 * Live (deployed) evidence capture for PKPilot0025 / Rúna.
 *
 * Runs against https://hyangdan2.github.io/PKPilot0025/ and saves screenshots to
 * /workspace/downloads/pkpilot0025-bna-02/live/.
 *   node scripts/smoke-live-evidence.mjs [baseUrl]
 */
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { CHROMIUM_EXECUTABLE, LAUNCH_ARGS } from './browser-env.mjs';

const BASE = (process.argv[2] ?? 'https://hyangdan2.github.io/PKPilot0025/').replace(/\/?$/, '/');
const OUT = '/workspace/downloads/pkpilot0025-bna-02/live';
await mkdir(OUT, { recursive: true });

const MOCK_SETTINGS = {
  version: 1,
  theme: 'dark',
  locale: 'en',
  onboardingDone: true,
  tutorialDone: true,
  mode: 'mock',
  providers: [],
  runtime: { maxIterations: 6, runTimeoutMs: 120000, toolTimeoutMs: 15000, autoApproveReads: true, allowlist: [] },
  ui: { sidebarCollapsed: false, inspectorCollapsed: false, sidebarWidth: 272, inspectorWidth: 372 },
};

const report = { generatedAt: new Date().toISOString(), base: BASE, shots: [], checks: [], consoleErrors: [] };

function check(name, ok, detail) {
  report.checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

const browser = await chromium.launch({ executablePath: CHROMIUM_EXECUTABLE, args: LAUNCH_ARGS });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

function watch(page, label) {
  page.on('console', (m) => {
    if (m.type() === 'error') report.consoleErrors.push({ page: label, text: m.text() });
  });
  page.on('pageerror', (e) => report.consoleErrors.push({ page: label, text: e.message }));
}

async function shot(page, name) {
  const path = `${OUT}/${name}.png`;
  await page.screenshot({ path });
  report.shots.push(path);
  console.log(`saved ${name}.png`);
}

async function waitRunDone(page) {
  await page.getByTestId('stop-button').waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  await page.getByTestId('stop-button').waitFor({ state: 'detached', timeout: 90000 });
  await page.locator('.stream-caret').waitFor({ state: 'detached', timeout: 20000 }).catch(() => {});
  await sleep(700);
}

async function resetDemo(page) {
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByTestId('reset-demo').click();
  await sleep(900);
}

async function runScenario(page, id) {
  await resetDemo(page);
  await page.getByTestId('scenario-select').selectOption(id);
  await page.getByTestId('use-sample-prompt').click();
  await page.getByTestId('send-button').click();
  await waitRunDone(page);
}

// 1. Landing
const landing = await context.newPage();
watch(landing, 'landing');
let res = await landing.goto(BASE, { waitUntil: 'networkidle', timeout: 60000 });
check('landing 200', res?.status() === 200, `status=${res?.status()}`);
check('landing title', (await landing.title()).includes('Rúna'), await landing.title());
await sleep(600);
await shot(landing, 'landing');
await landing.close();

// 2. First visit: onboarding modal on a clean profile
const first = await context.newPage();
watch(first, 'first-visit');
res = await first.goto(`${BASE}app/?mode=mock`, { waitUntil: 'networkidle', timeout: 60000 });
check('app/?mode=mock 200', res?.status() === 200, `status=${res?.status()}`);
const onboarding = await first.getByTestId('onboarding-start-demo').waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
check('first-visit onboarding modal', onboarding, onboarding ? '' : 'no onboarding modal on a clean profile');
await sleep(500);
await shot(first, 'app-mock-first-visit');
if (onboarding) {
  await first.getByTestId('onboarding-start-demo').click();
  await sleep(1200);
  check('onboarding opens Mock Mode', await first.getByTestId('mock-banner').waitFor({ timeout: 15000 }).then(() => true).catch(() => false));
  await shot(first, 'app-mock-after-onboarding');
}
await first.close();

// 3. Mock Mode boot with a settled profile
const page = await context.newPage();
watch(page, 'app-mock');
await page.addInitScript((settings) => {
  localStorage.setItem('runa.settings.v1', JSON.stringify(settings));
}, MOCK_SETTINGS);
res = await page.goto(`${BASE}app/?mode=mock`, { waitUntil: 'networkidle', timeout: 60000 });
check('seeded app/?mode=mock 200', res?.status() === 200, `status=${res?.status()}`);
const banner = await page.getByTestId('mock-banner').waitFor({ timeout: 20000 }).then(() => true).catch(() => false);
check('mock banner visible', banner);
await sleep(800);
await shot(page, 'app-mock');
check('mock banner bar', await page.getByTestId('mock-bar').isVisible().catch(() => false));

// 3. M02 scenario run: tool trace in the inspector
await runScenario(page, 'M02');
const messages = await page.locator('.message-assistant, .message-user').count().catch(() => 0);
check('M02 produced messages', messages > 0, `messages=${messages}`);
await page.getByTestId('tab-tools').click();
await sleep(400);
const toolRows = await page.locator('.inspector-body .event-row, .inspector-body li, .inspector-body tr').count().catch(() => 0);
const toolPanelText = (await page.locator('.inspector-body').innerText().catch(() => '')).slice(0, 400);
check('M02 tool trace rendered', toolRows > 0, `rows=${toolRows} text=${JSON.stringify(toolPanelText.slice(0, 160))}`);
await shot(page, 'app-mock-m02-tool-trace');

// 4. M04 chart
await runScenario(page, 'M04');
const chartToggle = page.locator('.chart-toggle').first();
const hasChart = (await chartToggle.count()) > 0;
if (hasChart) await chartToggle.click();
await sleep(600);
check('M04 chart toggle', hasChart);
await shot(page, 'app-mock-m04-chart');

// 5. M07 workspace write
await runScenario(page, 'M07');
await shot(page, 'app-mock-m07-workspace');

// 6. M08 approval gate
await resetDemo(page);
await page.getByTestId('scenario-select').selectOption('M08');
await page.getByTestId('use-sample-prompt').click();
await page.getByTestId('send-button').click();
const approval = await page.getByTestId('approval-approve').waitFor({ timeout: 40000 }).then(() => true).catch(() => false);
check('M08 approval gate appears', approval);
await sleep(400);
await shot(page, 'app-mock-m08-approval');
if (approval) {
  await page.getByTestId('approval-approve').click();
  await waitRunDone(page);
}

// 7. Mobile mock
const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
watch(mobile, 'mobile-mock');
await mobile.addInitScript((settings) => {
  localStorage.setItem('runa.settings.v1', JSON.stringify(settings));
}, MOCK_SETTINGS);
await mobile.goto(`${BASE}app/?mode=mock`, { waitUntil: 'networkidle', timeout: 60000 });
check('mobile mock bar', await mobile.getByTestId('mock-bar').waitFor({ timeout: 20000 }).then(() => true).catch(() => false));
await sleep(800);
await shot(mobile, 'app-mock-mobile');
await mobile.close();
await page.close();

// 8. The other published routes
for (const [route, name] of [
  ['report/', 'report'],
  ['qa/', 'qa'],
  ['docs/', 'docs'],
  ['benchmark/', 'benchmark'],
]) {
  const p = await context.newPage();
  watch(p, route);
  const r = await p.goto(`${BASE}${route}`, { waitUntil: 'networkidle', timeout: 60000 });
  check(`${route} 200`, r?.status() === 200, `status=${r?.status()}`);
  await sleep(400);
  await shot(p, name);
  await p.close();
}

await browser.close();

report.pass = report.checks.every((c) => c.ok) && report.consoleErrors.length === 0;
await mkdir('docs/qa', { recursive: true });
const { writeFile } = await import('node:fs/promises');
await writeFile('docs/qa/live-evidence.json', JSON.stringify(report, null, 2));
console.log(`\nconsole errors: ${report.consoleErrors.length}`);
console.log(`pass: ${report.pass}`);
process.exit(report.pass ? 0 : 1);
