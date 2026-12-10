/**
 * WO-BNA-02 evidence capture.
 *
 * Boots the production build in headless Chromium, drives the Mock Mode demo
 * scenarios and saves the screenshots the engineering dashboard links to.
 * Files land in /workspace/downloads/pkpilot0025-bna-02/ for inspection.
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, copyFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const OUT = '/workspace/downloads/pkpilot0025-bna-02';
const REPO = '/workspace/repos/PKPilot0025';
const BASE = 'http://127.0.0.1:4290/PKPilot0025';
const SHOTS = process.env.SHOTS_DIR ?? `${REPO}/docs/screenshots`;

mkdirSync(OUT, { recursive: true });
mkdirSync(SHOTS, { recursive: true });

const server = spawn('node', ['scripts/serve.mjs', 'dist', '4290', '/PKPilot0025/'], {
  cwd: REPO,
  stdio: 'ignore',
});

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

async function shot(page, name, options = {}) {
  // Toasts from Reset would otherwise stack across the evidence frames.
  for (let index = 0; index < 8; index += 1) {
    const button = page.locator('.toast button');
    if ((await button.count()) === 0) break;
    await button.first().click({ timeout: 2000 }).catch(() => {});
  }
  await sleep(250);
  const path = `${OUT}/${name}.png`;
  await page.screenshot({ path, ...options });
  copyFileSync(path, `${SHOTS}/${name}.png`);
  console.log(`saved ${name}.png`);
}

async function waitRunDone(page) {
  // Give the run a moment to start (the Stop button replaces Send), then wait
  // for it to finish so the screenshot shows a settled state.
  await page.getByTestId('stop-button').waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  await page.getByTestId('stop-button').waitFor({ state: 'detached', timeout: 90000 });
  await page.locator('.stream-caret').waitFor({ state: 'detached', timeout: 20000 }).catch(() => {});
  await sleep(900);
}

async function resetDemo(page) {
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByTestId('reset-demo').click();
  await sleep(1000);
}

async function runScenario(page, id) {
  await resetDemo(page);
  await page.getByTestId('scenario-select').selectOption(id);
  await page.getByTestId('use-sample-prompt').click();
  await page.getByTestId('send-button').click();
  await waitRunDone(page);
}

async function main() {
  await sleep(1200);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', ],
  });

  // Landing page
  const landing = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await landing.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await shot(landing, 'bna02-01-landing-demo-cta');
  await landing.close();

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.context().addInitScript((settings) => {
    localStorage.setItem('runa.settings.v1', JSON.stringify(settings));
  }, MOCK_SETTINGS);
  await page.goto(`${BASE}/app/?mode=mock`, { waitUntil: 'networkidle' });
  await page.getByTestId('mock-banner').waitFor();
  await sleep(600);
  await shot(page, 'bna02-02-mock-boot');

  // M02 calculator with the inspector on the tools tab
  await runScenario(page, 'M02');
  await page.getByTestId('tab-tools').click();
  await sleep(300);
  await shot(page, 'bna02-03-m02-tool-trace');

  // M04 chart
  await runScenario(page, 'M04');
  const chart = page.locator('.chart-toggle').first();
  if (await chart.count()) await chart.click();
  await sleep(500);
  await shot(page, 'bna02-04-m04-chart');

  // M07 multi-step, file visible in the explorer
  await runScenario(page, 'M07');
  await shot(page, 'bna02-05-m07-workspace-write');

  // M09 blocked external HTTP
  await runScenario(page, 'M09');
  await page.getByTestId('tab-tools').click();
  await sleep(300);
  await shot(page, 'bna02-06-m09-external-blocked');

  // M12 iteration limit reported as max_iterations, not completed
  await runScenario(page, 'M12');
  await page.getByTestId('tab-state').click();
  await sleep(300);
  await shot(page, 'bna02-07-m12-iteration-limit');

  // M08 approval dialog
  await resetDemo(page);
  await page.getByTestId('tab-graph').click();
  await page.getByTestId('scenario-select').selectOption('M08');
  await page.getByTestId('use-sample-prompt').click();
  await page.getByTestId('send-button').click();
  await page.getByTestId('approval-approve').waitFor({ timeout: 30000 });
  await sleep(400);
  await shot(page, 'bna02-08-m08-approval');
  await page.getByTestId('approval-approve').click();
  await waitRunDone(page);

  // Checkpoint tab (simulated tokens separated from real latency)
  await page.getByTestId('tab-checkpoint').click();
  await sleep(300);
  await shot(page, 'bna02-09-checkpoint-simulated');

  // Mode switch guard while a run is in flight
  await page.getByTestId('tab-graph').click();
  await page.getByTestId('scenario-select').selectOption('M11');
  await page.getByTestId('use-sample-prompt').click();
  await page.getByTestId('send-button').click();
  await page.getByTestId('stop-button').waitFor({ timeout: 15000 });
  await page.getByTestId('mode-toggle').click();
  await page.getByTestId('confirm-mode-switch').waitFor();
  await sleep(300);
  await shot(page, 'bna02-10-mode-switch-guard');
  await page.getByTestId('cancel-mode-switch').click();
  await page.getByTestId('stop-button').click();
  await sleep(600);

  // Mobile mock view
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mobile.context().addInitScript((settings) => {
    localStorage.setItem('runa.settings.v1', JSON.stringify(settings));
  }, MOCK_SETTINGS);
  await mobile.goto(`${BASE}/app/?mode=mock`, { waitUntil: 'networkidle' });
  await mobile.getByTestId('mock-bar').waitFor();
  await sleep(600);
  await shot(mobile, 'bna02-11-mobile-mock');

  await browser.close();
  server.kill('SIGTERM');
  console.log('done');
}

main().catch(async (error) => {
  console.error(error);
  server.kill('SIGTERM');
  process.exitCode = 1;
});
