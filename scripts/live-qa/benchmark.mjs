/**
 * Gate C — Intelligence Benchmark for `PKPilot0025-WO-LIVE-01`.
 *
 * Reuses the repository's existing 30-task dataset (`benchmark/dataset.json`)
 * unchanged, but runs every task through the *real* model via the real agent
 * runtime in the browser: real tool selection, real tool execution, real
 * IndexedDB workspace, real checkpoints.
 *
 * Two correctness numbers are reported for every task:
 *   - `strict`: the dataset's own `expect` string (written for the deterministic
 *     fixture model's phrasing) appears in the answer, punctuation-normalised.
 *   - `criteria`: the QA-normalised acceptance for the same task — what a
 *     correct *live* answer must contain (regex) plus, for workspace tasks, the
 *     artifact actually existing. This is what `Task Success Rate` uses, and
 *     every criterion is listed in the report so the judgement is auditable.
 *
 * Token counts and LLM call counts come from the QA proxy, i.e. from the
 * provider's own `usage` field — not from the UI.
 */
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startStaticServer } from '../static-server.mjs';
import { existsSync } from 'node:fs';

const OUT = process.env.LIVE_OUT ?? 'docs/qa/nvidia-live';
const BASE = process.env.LIVE_PROVIDER_BASE ?? 'http://127.0.0.1:4180/v1';
const MODEL = process.env.LIVE_MODEL ?? '';
const PROXY = process.env.LIVE_PROXY_URL ?? 'http://127.0.0.1:4180';
const SITE_PORT = Number(process.env.LIVE_SITE_PORT ?? 4173);
const SITE_BASE = '/PKPilot0025/';
const PLACEHOLDER_KEY = 'qa-loopback-proxy';
const TASK_TIMEOUT_MS = Number(process.env.LIVE_TASK_TIMEOUT_MS ?? 180_000);
/** Tasks whose dataset prompt refers to data the repository never supplies (fixture-only). */
const FIXTURE_DEPENDENT = new Set(['B14', 'B16', 'B17', 'B18', 'B19', 'B29']);

/** QA-normalised acceptance per dataset task (regex source, case-insensitive unless noted). */
const CRITERIA = {
  B01: '1,?472',
  B02: '\\b24\\b',
  B03: '1,?024',
  B04: '\\b18\\b',
  B05: '\\b5\\b',
  B06: '2027-01-24',
  B07: '\\b364\\b',
  B08: '2026-12-10',
  B09: 'RÚNA|RUNA',
  B10: '\\b4\\b',
  B11: 'hello-langgraph-world',
  B12: 'a-b-c',
  B13: 'valid|유효|true',
  B14: '\\bfirst\\b',
  B15: 'merged|\\{"a":\\s*1.*"b":\\s*2',
  B16: 'mean[^\\n]{0,40}\\b2\\b|\\b2\\b[^\\n]{0,20}mean',
  B17: '\\b2\\b[^\\n]{0,20}(row|entries|record|행)',
  B18: 'x[^\\n]{0,60}(\\b2\\b|twice|두)',
  B19: 'y[^\\n]{0,30}\\b5\\b',
  B20: 'notes/bench\\.txt',
  B21: 'fixture',
  B22: 'bench\\.txt',
  B23: 'notes/bench\\.txt',
  B24: 'chart|차트|\\.svg',
  B25: 'chart|차트|\\.svg',
  B26: '2027-01-24',
  B27: 'roundtrip',
  B28: '\\bVALID\\b',
  B29: 'mean[^\\n]{0,40}\\b5\\b|\\b5\\b[^\\n]{0,20}mean',
  B30: '\\b3\\b[^\\n]{0,20}(key|키)|three keys',
};

const ARTIFACT = {
  B20: 'notes/bench.txt',
  B22: 'notes/bench.txt',
  B23: 'notes/bench.txt',
  B27: 'notes/roundtrip.txt',
  B24: '.svg',
  B25: '.svg',
};

function normalise(text) {
  return String(text ?? '')
    // Models emit typographic dashes (U+2010…U+2015, U+2212) in ISO dates; the
    // dataset's expectations use ASCII hyphens, so both sides are folded first.
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function percentile(values, p) {
  const list = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!list.length) return null;
  const index = Math.min(list.length - 1, Math.max(0, Math.ceil((p / 100) * list.length) - 1));
  return Math.round(list[index]);
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

async function proxyStats() {
  try {
    const response = await fetch(`${PROXY}/__stats`);
    return await response.json();
  } catch {
    return null;
  }
}

const LIMIT = Number(process.env.LIVE_BENCH_LIMIT ?? 0);
const allTasks = JSON.parse(await readFile('benchmark/dataset.json', 'utf8'));
const dataset = LIMIT > 0 ? allTasks.slice(0, LIMIT) : allTasks;
await mkdir(OUT, { recursive: true });

const server = await startStaticServer({ root: 'dist', port: SITE_PORT, base: SITE_BASE });
const launchOptions = { args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] };
if (process.env.CHROMIUM_EXECUTABLE && existsSync(process.env.CHROMIUM_EXECUTABLE)) {
  launchOptions.executablePath = process.env.CHROMIUM_EXECUTABLE;
}
const browser = await chromium.launch(launchOptions);
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });

const settings = {
  version: 1,
  theme: 'dark',
  locale: 'en',
  onboardingDone: true,
  tutorialDone: true,
  mode: 'real',
  providers: [{ id: 'p_live', name: 'NVIDIA NIM (QA proxy)', baseUrl: BASE, modelId: MODEL, models: [MODEL], createdAt: 1 }],
  activeProviderId: 'p_live',
  runtime: { maxIterations: 8, runTimeoutMs: 240_000, toolTimeoutMs: 25_000, autoApproveReads: true, allowlist: [] },
  ui: { sidebarCollapsed: false, inspectorCollapsed: false, sidebarWidth: 272, inspectorWidth: 372 },
};
await context.addInitScript((value) => localStorage.setItem('runa.settings.v1', JSON.stringify(value)), settings);
const page = await context.newPage();
await page.goto(`${server.url}app/`, { waitUntil: 'domcontentloaded' });
await page.getByTestId('composer-input').waitFor({ timeout: 60_000 });
await page.locator('.app[data-runtime-lifecycle="ready"]').waitFor({ timeout: 60_000 });
await page.getByTestId('open-settings').click();
await page.getByRole('button', { name: 'AI Provider', exact: true }).click();
await page.getByTestId('provider-key').fill(PLACEHOLDER_KEY);
await page.getByTestId('provider-save').click();
await page.getByText('Provider saved').waitFor({ timeout: 20_000 });
await page.keyboard.press('Escape');

const metric = async (name) => {
  const locator = page.locator(`[data-metric="${name}"]`);
  const ms = await locator.getAttribute('data-ms').catch(() => null);
  if (ms !== null && ms !== '') return Number(ms);
  return null;
};

async function newSession() {
  await page.getByTestId('new-session').first().click();
  await page.waitForTimeout(250);
  await page.getByTestId('composer-input').waitFor({ timeout: 30_000 });
}

async function runTask(task) {
  const before = await proxyStats();
  await newSession();
  const prompt = task.prompt;
  const input = page.getByTestId('composer-input');
  await input.fill(prompt);
  const started = Date.now();
  await page.getByTestId('send-button').click();
  // A fast provider can finish before Stop is painted; never spend the timeout
  // waiting for a button that already went away.
  await page.getByTestId('stop-button').waitFor({ state: 'visible', timeout: 2_000 }).catch(() => undefined);

  let timedOut = false;
  try {
    await page.waitForFunction(() => !document.querySelector('[data-testid="stop-button"]'), null, { timeout: TASK_TIMEOUT_MS });
  } catch {
    timedOut = true;
    await page.getByTestId('stop-button').click().catch(() => undefined);
  }
  const latencyMs = Date.now() - started;
  await page.waitForTimeout(150);

  const errorText = (await page.locator('.message-error').last().innerText().catch(() => '')) || '';
  const answer = (await page.locator('.message-assistant .markdown').last().innerText().catch(() => '')) || '';
  const ttft = await metric('ttft');
  const iterations = Number((await page.locator('[data-metric="iterations"]').innerText().catch(() => '0')) || 0);
  const tokensUi = Number(((await page.locator('[data-metric="tokens"]').innerText().catch(() => '0')) || '0').replace(/[^\d]/g, ''));

  await page.getByTestId('tab-tools').click().catch(() => undefined);
  const tools = await page
    .locator('.tool-trace li')
    .evaluateAll((nodes) =>
      nodes.map((node) => ({
        name: node.querySelector('strong')?.textContent?.trim() ?? '',
        ok: (node.getAttribute('class') ?? '').includes('is-ok'),
        result: (node.querySelector('.tool-trace-result')?.textContent ?? '').slice(0, 300),
      })),
    )
    .catch(() => []);
  await page.getByTestId('tab-graph').click().catch(() => undefined);

  const artifactPath = ARTIFACT[task.id];
  let artifactPresent = null;
  if (artifactPath) {
    const row = page.getByTestId('file-row').filter({ hasText: artifactPath }).first();
    artifactPresent = (await row.count()) > 0;
  }

  const after = await proxyStats();
  const llmCalls = before && after ? after.requests - before.requests : null;
  const tokens = before && after
    ? {
        prompt: after.usage.prompt - before.usage.prompt,
        completion: after.usage.completion - before.usage.completion,
        total: after.usage.total - before.usage.total,
      }
    : null;

  const normalisedAnswer = normalise(answer);
  const strictExpect = normalise(task.expect).toLowerCase();
  const strict = normalisedAnswer.toLowerCase().includes(strictExpect);
  const criteriaRe = new RegExp(CRITERIA[task.id] ?? task.expect, 'i');
  const criteriaHit = criteriaRe.test(normalisedAnswer) || (artifactPath ? Boolean(artifactPresent) : false);

  const expectedTools = [...new Set(task.plan.map((step) => step.name))];
  const actualTools = tools.map((tool) => tool.name);
  const toolSelectionOk = expectedTools.every((name) => actualTools.includes(name));
  const toolExecutionOk = tools.length > 0 && tools.every((tool) => tool.ok) && expectedTools.some((name) => actualTools.includes(name));
  const quotaHit = /quota|rate.?limit|429|402|insufficient/i.test(errorText) || (after?.rateLimited ?? 0) > 0;

  return {
    taskId: task.id,
    category: task.category,
    prompt,
    expected_tools: expectedTools.join('|'),
    actual_tools: actualTools.join('|'),
    strict,
    criteria_hit: criteriaHit,
    tool_selection_ok: toolSelectionOk,
    tool_execution_ok: toolExecutionOk,
    output_correct: criteriaHit,
    success: !timedOut && !errorText && criteriaHit && toolExecutionOk,
    timed_out: timedOut,
    error: errorText.slice(0, 300),
    latency_ms: latencyMs,
    ttft_ms: ttft,
    iterations,
    llm_calls: llmCalls,
    tokens_prompt: tokens?.prompt ?? null,
    tokens_completion: tokens?.completion ?? null,
    tokens_total: tokens?.total ?? tokensUi,
    artifact_present: artifactPresent,
    answer: answer.replace(/\s+/g, ' ').slice(0, 400),
    quota_hit: quotaHit,
  };
}

const rows = [];
let stoppedReason = null;
for (const task of dataset) {
  let row;
  try {
    row = await runTask(task);
  } catch (error) {
    row = {
      taskId: task.id,
      category: task.category,
      prompt: task.prompt,
      expected_tools: task.plan.map((step) => step.name).join('|'),
      actual_tools: '',
      strict: false,
      criteria_hit: false,
      tool_selection_ok: false,
      tool_execution_ok: false,
      output_correct: false,
      success: false,
      timed_out: false,
      error: String(error?.message ?? error).slice(0, 300),
      latency_ms: null,
      ttft_ms: null,
      iterations: null,
      llm_calls: null,
      tokens_prompt: null,
      tokens_completion: null,
      tokens_total: null,
      artifact_present: null,
      answer: '',
      quota_hit: false,
    };
  }
  rows.push(row);
  console.log(`${row.taskId} ${row.success ? 'PASS' : 'FAIL'} ${row.latency_ms ?? '-'}ms tools=[${row.actual_tools}] criteria=${row.criteria_hit} strict=${row.strict}${row.error ? ` error=${row.error.slice(0, 80)}` : ''}`);
  if (row.quota_hit) {
    stoppedReason = 'provider quota or rate limit';
    break;
  }
  await page.waitForTimeout(300);
}

await browser.close();
await server.close();

const completed = rows.length;
const latencies = rows.map((row) => row.latency_ms).filter((value) => Number.isFinite(value));
const ttfts = rows.map((row) => row.ttft_ms).filter((value) => Number.isFinite(value));
const totalTokens = rows.reduce((sum, row) => sum + (row.tokens_total ?? 0), 0);
const promptTokens = rows.reduce((sum, row) => sum + (row.tokens_prompt ?? 0), 0);
const completionTokens = rows.reduce((sum, row) => sum + (row.tokens_completion ?? 0), 0);
const llmCalls = rows.reduce((sum, row) => sum + (row.llm_calls ?? 0), 0);

const summary = {
  tasks: completed,
  datasetSize: dataset.length,
  partial: completed < dataset.length,
  stoppedReason,
  success: rows.filter((row) => row.success).length,
  successRate: completed ? Math.round((rows.filter((row) => row.success).length / completed) * 1000) / 10 : null,
  criteriaHit: rows.filter((row) => row.criteria_hit).length,
  strictHit: rows.filter((row) => row.strict).length,
  toolSelectionAccuracy: completed ? Math.round((rows.filter((row) => row.tool_selection_ok).length / completed) * 1000) / 10 : null,
  toolExecutionAccuracy: completed ? Math.round((rows.filter((row) => row.tool_execution_ok).length / completed) * 1000) / 10 : null,
  outputCorrectness: completed ? Math.round((rows.filter((row) => row.output_correct).length / completed) * 1000) / 10 : null,
  llmCalls,
  tokens: {
    prompt: promptTokens,
    completion: completionTokens,
    total: totalTokens,
    available: promptTokens + completionTokens + totalTokens > 0,
    note: promptTokens + completionTokens + totalTokens > 0
      ? 'provider-reported usage, summed over the benchmark calls'
      : 'N/A — the endpoint omits usage on streamed responses (non-streamed calls do report it; see gate-a.json)',
  },
  fixtureDependent: [...FIXTURE_DEPENDENT].filter((id) => rows.some((row) => row.taskId === id)),
  adjustedForFixtureDependent: (() => {
    const scored = rows.filter((row) => !FIXTURE_DEPENDENT.has(row.taskId));
    return {
      tasks: scored.length,
      success: scored.filter((row) => row.success).length,
      successRate: scored.length ? Math.round((scored.filter((row) => row.success).length / scored.length) * 1000) / 10 : null,
      note: 'Excludes dataset tasks whose prompt refers to data the repository never supplies (fixture-only prompts); reported alongside the unadjusted rate, not instead of it.',
    };
  })(),
  latency: { p50: percentile(latencies, 50), p95: percentile(latencies, 95), min: latencies.length ? Math.round(Math.min(...latencies)) : null, max: latencies.length ? Math.round(Math.max(...latencies)) : null },
  ttft: { p50: percentile(ttfts, 50), p95: percentile(ttfts, 95), samples: ttfts.length },
  byCategory: {},
};

for (const category of [...new Set(rows.map((row) => row.category))]) {
  const group = rows.filter((row) => row.category === category);
  summary.byCategory[category] = {
    tasks: group.length,
    success: group.filter((row) => row.success).length,
    p50: percentile(group.map((row) => row.latency_ms), 50),
  };
}

const header = [
  'task_id', 'category', 'prompt', 'success', 'output_correct', 'criteria_hit', 'strict_dataset_expect',
  'tool_selection_ok', 'tool_execution_ok', 'expected_tools', 'actual_tools', 'latency_ms', 'ttft_ms',
  'iterations', 'llm_calls', 'tokens_prompt', 'tokens_completion', 'tokens_total', 'artifact_present', 'timed_out', 'error', 'answer',
];
const csv = [header.join(','), ...rows.map((row) => header.map((key) => csvCell(row[key])).join(','))].join('\n');

await writeFile(join(OUT, 'benchmark-raw-results.csv'), `${csv}\n`);
await writeFile(
  join(OUT, 'gate-c.json'),
  JSON.stringify(
    {
      kind: 'nvidia-live-qa/gate-c',
      generatedAt: new Date().toISOString(),
      provider: { baseUrl: BASE, model: MODEL, connection: 'proxy-assisted (loopback QA proxy)' },
      dataset: { file: 'benchmark/dataset.json', tasks: allTasks.length, ran: dataset.length, note: 'Reused unchanged from the repository. Prompts keep their original [[Bxx]] marker.' },
      criteria: { note: 'QA-normalised acceptance used for Task Success Rate; `strict_dataset_expect` is the dataset’s own fixture-phrasing match, reported separately.', table: CRITERIA, artifacts: ARTIFACT },
      summary,
      rows,
    },
    null,
    2,
  ),
);

console.log('\n=== GATE C ===');
console.log(JSON.stringify(summary, null, 2));
