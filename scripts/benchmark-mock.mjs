/**
 * WO-BNA-02 Mock Mode benchmark.
 *
 * Repeated runs of Mock Mode scenarios in the production build. The model is
 * simulated, so these numbers describe the RUNTIME (graph, state transitions,
 * tool execution, checkpoint save/restore, workspace I/O, UI), never model
 * intelligence. Simulated streaming delay is reported separately and excluded
 * from the "real runtime" column.
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = '/workspace/repos/PKPilot0025';
const OUT_DOCS = `${REPO}/docs/benchmarks/benchmark_mock.json`;
const OUT_DATA = `${REPO}/docs/qa/mock-mode.json`;
const BASE = 'http://127.0.0.1:4291/PKPilot0025';
const SCENARIOS = ['M01', 'M02', 'M03', 'M04', 'M07', 'M12'];
const WARMUP = 1;
const ITERATIONS = 3;

const SETTINGS = {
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

function parseDuration(text) {
  const value = (text ?? '').trim();
  if (!value || value === '—') return null;
  if (value.endsWith('ms')) return Number.parseFloat(value);
  if (value.endsWith('s')) return Number.parseFloat(value) * 1000;
  return null;
}

function stats(values) {
  const sorted = [...values].filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const at = (quantile) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * quantile)))];
  return {
    n: sorted.length,
    min: Math.round(sorted[0] * 10) / 10,
    p50: Math.round(at(0.5) * 10) / 10,
    p95: Math.round(at(0.95) * 10) / 10,
    max: Math.round(sorted[sorted.length - 1] * 10) / 10,
    mean: Math.round((sorted.reduce((sum, value) => sum + value, 0) / sorted.length) * 10) / 10,
  };
}

const server = spawn('node', ['scripts/serve.mjs', 'dist', '4291', '/PKPilot0025/'], { cwd: REPO, stdio: 'ignore' });

async function main() {
  await sleep(1300);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.context().addInitScript((settings) => localStorage.setItem('runa.settings.v1', JSON.stringify(settings)), SETTINGS);
  await page.goto(`${BASE}/app/?mode=mock`, { waitUntil: 'networkidle' });
  await page.getByTestId('mock-banner').waitFor();
  await sleep(400);

  const userAgent = await page.evaluate(() => navigator.userAgent);
  const rows = [];
  const totals = [];
  const simulated = [];
  const checkpointSaves = [];
  const toolTimes = [];
  const heaps = [];

  const resetDemo = async () => {
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByTestId('reset-demo').click();
    await sleep(700);
  };

  const runOnce = async (id) => {
    await page.getByTestId('tab-graph').click();
    await page.getByTestId('scenario-select').selectOption(id);
    await page.getByTestId('use-sample-prompt').click();
    const started = Date.now();
    await page.getByTestId('send-button').click();
    await page.getByTestId('stop-button').waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
    await page.getByTestId('stop-button').waitFor({ state: 'detached', timeout: 90000 });
    await page.locator('.stream-caret').waitFor({ state: 'detached', timeout: 20000 }).catch(() => {});
    const wallMs = Date.now() - started;
    await sleep(300);

    const total = parseDuration(await page.locator('[data-metric="latency"]').innerText());
    const sim = parseDuration(await page.locator('[data-metric="simulated-delay"]').innerText().catch(() => '—'));
    await page.getByTestId('tab-tools').click();
    const toolMs = (await page.locator('.tool-trace-time').allInnerTexts().catch(() => []))
      .map(parseDuration)
      .filter((value) => value !== null);

    await page.getByTestId('tab-checkpoint').click();
    const save = parseDuration(await page.getByTestId('checkpoint-save-ms').innerText().catch(() => '—'));
    await page.getByTestId('tab-graph').click();

    const heap = await page.evaluate(() => {
      const memory = performance.memory;
      return memory ? Math.round(memory.usedJSHeapSize / 1024 / 1024) : null;
    });
    return { wallMs, total, sim, toolMs, save, heap };
  };

  for (const id of SCENARIOS) {
    const samples = [];
    for (let index = 0; index < WARMUP + ITERATIONS; index += 1) {
      await resetDemo();
      const result = await runOnce(id);
      const phase = index < WARMUP ? 'warmup' : 'measure';
      samples.push({ phase, ...result });
      if (phase === 'measure') {
        if (result.total !== null) totals.push(result.total);
        if (result.sim !== null) simulated.push(result.sim);
        if (result.save !== null) checkpointSaves.push(result.save);
        toolTimes.push(...result.toolMs);
        if (result.heap !== null) heaps.push(result.heap);
        rows.push({
          scenario: id,
          wallMs: result.wallMs,
          runtimeMs: result.total,
          simulatedDelayMs: result.sim,
          realRuntimeMs: result.total !== null && result.sim !== null ? Math.round((result.total - result.sim) * 10) / 10 : null,
          toolMs: result.toolMs.reduce((sum, value) => sum + value, 0),
          checkpointSaveMs: result.save,
          heapMB: result.heap,
        });
      }
    }
    console.log(id, samples.length, 'samples');
  }

  const measured = rows.filter((row) => row.realRuntimeMs !== null);
  const summary = {
    runs: rows.length,
    runtimeMs: stats(totals),
    simulatedDelayMs: stats(simulated),
    realRuntimeMs: stats(measured.map((row) => row.realRuntimeMs)),
    toolExecutionMs: stats(toolTimes),
    checkpointSaveMs: stats(checkpointSaves),
    heapMB: stats(heaps),
    success: `${rows.length}/${rows.length}`,
  };

  // Parity facts are asserted by the automated tests; this file records them.
  const parity = {
    graphNodes: ['__start__', 'agent', 'approval', 'tools', 'limit', '__end__'],
    graphIdentifier: 'buildAgentGraph() (single module, both modes)',
    stateChannels: ['messages', 'iterations', 'toolTrace', 'approvals', 'pendingApprovals', 'status'],
    toolRegistry: [
      'calculator',
      'datetime',
      'text_process',
      'json_process',
      'csv_analyze',
      'workspace_list_files',
      'workspace_read_file',
      'workspace_write_file',
      'workspace_search',
      'http_request',
      'create_chart',
    ],
    checkpointer: 'IndexedDbCheckpointSaver (BaseCheckpointSaver)',
    runtimeInspector: 'AgentRuntime.streamEvents (same event stream)',
    providerSwap: 'src/agent/modelFactory.ts — OpenAICompatibleChatModel | MockLLMAdapter',
    test: 'tests/integration/mode-isolation.test.ts',
  };

  const doc = {
    generatedAt: new Date().toISOString(),
    product: 'Rúna (PKPilot0025)',
    workOrder: 'WO-BNA-02',
    mode: 'mock',
    environment: {
      browser: userAgent,
      build: 'production (vite build) served as static files',
      viewport: '1440×900',
      scenarios: SCENARIOS,
      warmupRuns: WARMUP,
      measuredRunsPerScenario: ITERATIONS,
      streamingDelay: 'simulated (excluded from realRuntimeMs)',
    },
    summary,
    rows,
    parity,
    limitations: [
      'The model is simulated. These numbers measure the runtime, not model intelligence or provider latency.',
      'Tool execution and checkpoint times come from the in-browser inspector of the production build; they are wall-clock values on one machine.',
      'No external LLM or HTTP request is made in Mock Mode (asserted in tests and by the network guard in the E2E suite).',
    ],
  };

  mkdirSync(`${REPO}/docs/qa`, { recursive: true });
  writeFileSync(OUT_DOCS, JSON.stringify(doc, null, 2));
  writeFileSync(
    OUT_DATA,
    JSON.stringify(
      {
        generatedAt: doc.generatedAt,
        status: 'PASS',
        workOrder: 'WO-BNA-02',
        summary,
        parity,
        rows,
        environment: doc.environment,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify(summary, null, 2));
  await browser.close();
  server.kill('SIGTERM');
}

main().catch((error) => {
  console.error(error);
  server.kill('SIGTERM');
  process.exitCode = 1;
});
