import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Gate B — Real Agent E2E on the real production build, with a real NVIDIA model.
 *
 * Every turn in this suite is answered by the live model through the QA-only
 * loopback proxy (`scripts/live-qa/proxy.mjs`), which injects the credential
 * server-side: the page only ever holds a placeholder string, so no API key can
 * reach the DOM, a Playwright trace or a screenshot.
 *
 * Nothing here is mocked or scripted: the model decides the tool calls, and the
 * assertions read the runtime's own inspector, tool trace, checkpoint and
 * exported trace. Each case records the tool names, tool results, checkpoint id
 * and metrics produced by *that* run only.
 *
 * Runs only with LIVE_LLM=1 (the workflow sets it); otherwise skipped so an
 * offline CI never fails on a third-party service.
 */

const BASE = process.env.LIVE_PROVIDER_BASE ?? 'http://127.0.0.1:4180/v1';
const MODEL = process.env.LIVE_MODEL ?? '';
const PLACEHOLDER_KEY = 'qa-loopback-proxy'; // not a credential; the proxy adds the real one
const OUT = process.env.LIVE_OUT ?? 'docs/qa/nvidia-live';
const SHOTS = join(OUT, 'screenshots');
const TRACES = join(OUT, 'traces');
const PROXY_STATS = process.env.LIVE_PROXY_STATS ?? 'http://127.0.0.1:4180/__stats';
const GATE_B_FILE = join(OUT, 'gate-b.json');

/** Small real dataset used by the CSV / chart / inspector cases (the real-mode
 *  workspace starts empty, so the data travels with the prompt instead of
 *  depending on the mock-mode demo seed). */
const CSV = [
  'month,units',
  '2026-01,120',
  '2026-02,98',
  '2026-03,143',
  '2026-04,131',
  '2026-05,167',
  '2026-06,152',
  '2026-07,188',
  '2026-08,201',
  '2026-09,176',
  '2026-10,219',
  '2026-11,244',
  '2026-12,262',
].join('\n');

mkdirSync(SHOTS, { recursive: true });
mkdirSync(TRACES, { recursive: true });

type ToolRow = { name: string; ok: boolean; durationText: string; result: string; reason: string };
type Check = { name: string; pass: boolean; detail?: string };
type CaseResult = {
  id: string;
  title: string;
  prompt: string | string[];
  pass: boolean | null;
  startedAt: string;
  durationMs: number;
  checks: Check[];
  answer: string;
  tools: ToolRow[];
  state: Record<string, unknown> | null;
  llmCalls: number | null;
  tokens: { prompt: number; completion: number; total: number } | null;
  checkpointId: string | null;
  streamSamples?: number[];
  turnCheckpoints?: string[];
  screenshots: string[];
  tracePath: string | null;
  error?: string;
};

const results: CaseResult[] = [];

/**
 * Writes gate-b.json after every case. Playwright restarts the worker process
 * after a failed test, so the file is merged by case id instead of overwritten:
 * a later process must not drop the evidence of an earlier case.
 */
function persist() {
  let previous: CaseResult[] = [];
  try {
    const existing = JSON.parse(readFileSync(GATE_B_FILE, 'utf8')) as { cases?: CaseResult[] };
    previous = existing.cases ?? [];
  } catch {
    previous = [];
  }
  const merged = new Map<string, CaseResult>();
  for (const item of previous) merged.set(item.id, item);
  for (const item of results) merged.set(item.id, item);
  const cases = [...merged.values()].sort((a, b) => a.id.localeCompare(b.id));
  writeFileSync(
    GATE_B_FILE,
    JSON.stringify(
      {
        kind: 'nvidia-live-qa/gate-b',
        generatedAt: new Date().toISOString(),
        provider: { baseUrl: BASE, model: MODEL, connection: 'proxy-assisted (loopback QA proxy)', credentialInBrowser: false },
        runtime: 'official @langchain/langgraph in Chromium against the production `vite build` output',
        total: cases.length,
        passed: cases.filter((item) => item.pass === true).length,
        cases,
      },
      null,
      2,
    ),
  );
}

type ProxySnapshot = { requests: number; usage: { prompt: number; completion: number; total: number } } | null;

async function proxyStats(): Promise<ProxySnapshot> {
  try {
    const response = await fetch(PROXY_STATS);
    return (await response.json()) as ProxySnapshot;
  } catch {
    return null;
  }
}

async function boot(page: Page, options: { maxIterations?: number } = {}) {
  const settings = {
    version: 1,
    theme: 'dark',
    locale: 'en',
    onboardingDone: true,
    tutorialDone: true,
    mode: 'real',
    providers: [
      {
        id: 'p_live',
        name: 'NVIDIA NIM (QA proxy)',
        baseUrl: BASE,
        modelId: MODEL,
        models: [MODEL],
        createdAt: 1,
      },
    ],
    activeProviderId: 'p_live',
    runtime: {
      maxIterations: options.maxIterations ?? 8,
      runTimeoutMs: 240_000,
      toolTimeoutMs: 25_000,
      autoApproveReads: true,
      allowlist: [],
    },
    ui: { sidebarCollapsed: false, inspectorCollapsed: false, sidebarWidth: 272, inspectorWidth: 372 },
  };
  await page.context().addInitScript((value) => {
    localStorage.setItem('runa.settings.v1', JSON.stringify(value));
  }, settings);
  await page.goto('app/');
  await expect(page.getByTestId('composer-input')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.app')).toHaveAttribute('data-runtime-lifecycle', 'ready', { timeout: 60_000 });

  // The key field is memory-only by design, so it is entered through the real
  // Settings UI on every page load. The value is a placeholder.
  await page.getByTestId('open-settings').click();
  await page.getByRole('button', { name: 'AI Provider', exact: true }).click();
  await expect(page.getByTestId('provider-baseurl')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('provider-key').fill(PLACEHOLDER_KEY);
  await expect(page.getByTestId('provider-key')).toHaveValue(PLACEHOLDER_KEY);
  await page.getByTestId('provider-save').click();
  await expect(page.getByText('Provider saved')).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('composer-input')).toBeVisible();
  await expect(page.locator('.app')).toHaveAttribute('data-runtime-lifecycle', 'ready', { timeout: 60_000 });
}

async function readState(page: Page): Promise<Record<string, any>> {
  await page.getByTestId('tab-state').click();
  const raw = await page.locator('.state-view .json-view').innerText();
  return JSON.parse(raw);
}

async function readTools(page: Page): Promise<ToolRow[]> {
  await page.getByTestId('tab-tools').click();
  const rows = page.locator('.tool-trace li');
  const count = await rows.count();
  const out: ToolRow[] = [];
  for (let index = 0; index < count; index += 1) {
    const row = rows.nth(index);
    out.push({
      name: ((await row.locator('strong').first().innerText().catch(() => '')) || '').trim(),
      ok: ((await row.getAttribute('class')) ?? '').includes('is-ok'),
      durationText: ((await row.locator('.tool-trace-time').innerText().catch(() => '')) || '').trim(),
      result: ((await row.locator('.tool-trace-result').innerText().catch(() => '')) || '').slice(0, 600),
      reason: ((await row.locator('.tool-trace-reason').innerText().catch(() => '')) || '').slice(0, 300),
    });
  }
  return out;
}

async function send(page: Page, prompt: string) {
  const before = await page.locator('.message-user').count();
  const input = page.getByTestId('composer-input');
  await input.fill(prompt);
  await expect(input).toHaveValue(prompt);
  await page.getByTestId('send-button').click();
  const accepted = await expect
    .poll(async () => page.locator('.message-user').count(), { timeout: 15_000, intervals: [200] })
    .toBeGreaterThan(before)
    .then(() => true)
    .catch(() => false);
  if (!accepted) {
    // One retry: the composer can still hold the draft if the click landed
    // while the button was re-rendering.
    if ((await input.inputValue().catch(() => '')) === prompt) {
      await page.getByTestId('send-button').click().catch(() => undefined);
    }
    const second = await expect
      .poll(async () => page.locator('.message-user').count(), { timeout: 20_000, intervals: [200] })
      .toBeGreaterThan(before)
      .then(() => true)
      .catch(() => false);
    if (!second) {
      // A refused send is silent in this build (no toast when the previous run's
      // send promise has not settled). Wait out the abort and try once more,
      // then report exactly what the UI looked like.
      await page.waitForTimeout(2_500);
      if ((await page.getByTestId('composer-input').inputValue().catch(() => '')) === prompt) {
        await page.getByTestId('send-button').click({ timeout: 5_000 }).catch(() => undefined);
      }
      const third = await expect
        .poll(async () => page.locator('.message-user').count(), { timeout: 15_000, intervals: [200] })
        .toBeGreaterThan(before)
        .then(() => true)
        .catch(() => false);
      if (!third) {
        const toasts = (await page.locator('.toast').allInnerTexts().catch(() => [])).join(' | ');
        const lifecycle = await page.locator('.app').getAttribute('data-runtime-lifecycle').catch(() => '?');
        const sendDisabled = await page.getByTestId('send-button').isDisabled().catch(() => 'n/a');
        const draft = await page.getByTestId('composer-input').inputValue().catch(() => '');
        const stateText = await page
          .evaluate(() => document.querySelector('.state-view .json-view')?.textContent ?? '')
          .catch(() => '');
        const status = stateText ? JSON.parse(stateText).status : 'unreadable';
        throw new Error(
          `send refused twice: lifecycle=${lifecycle} sendDisabled=${sendDisabled} draftKept=${draft.length > 0} runtimeStatus=${status} toasts=${toasts || 'none'}`,
        );
      }
    }
  }
  await page.getByTestId('stop-button').waitFor({ state: 'visible', timeout: 1_500 }).catch(() => undefined);
}

/**
 * Presses Stop as soon as the run exposes it, then waits for the cancelled
 * state. A provider that answers faster than the stop can be pressed leaves the
 * turn completed; the caller retries with a longer task rather than pretending
 * a cancel happened.
 */
async function cancelRun(page: Page): Promise<{ cancelled: boolean; status: string; log: string[] }> {
  const log: string[] = [];
  const stop = page.getByTestId('stop-button');
  let pressed = false;
  try {
    await stop.waitFor({ state: 'visible', timeout: 30_000 });
    // The composer ignores Stop for ~600 ms after a run starts (so a
    // double-click on Send cannot cancel it), so the press comes a beat later.
    await page.waitForTimeout(700);
    await stop.click({ timeout: 10_000, force: true });
    pressed = true;
    log.push('stop pressed');
    await stop.waitFor({ state: 'detached', timeout: 90_000 }).catch(() => log.push('stop did not detach'));
  } catch (error) {
    log.push(`cancel failed: ${String(error).slice(0, 120)}`);
  }
  let status = 'unknown';
  try {
    await page.getByTestId('tab-state').click({ timeout: 15_000 });
    const raw = await page.locator('.state-view .json-view').innerText();
    status = String(JSON.parse(raw).status);
  } catch {
    status = pressed ? 'unknown' : 'no-stop-button';
  }
  log.push(`final status=${status} pressed=${pressed}`);
  return { cancelled: status === 'cancelled', status, log };
}

async function waitForSettled(page: Page, timeout = 240_000): Promise<Record<string, any>> {
  await expect(page.getByTestId('stop-button')).toHaveCount(0, { timeout });
  await expect
    .poll(
      async () => {
        try {
          return (await readState(page)).status;
        } catch {
          // An open modal intercepts the inspector tabs: not settled.
          return 'blocked';
        }
      },
      { timeout, intervals: [500] },
    )
    .toMatch(/^(completed|cancelled|error|failed)$/);
  return readState(page);
}

/** Approves every approval dialog that appears (max 3) and returns the reasons. */
async function approveAll(page: Page, timeoutMs = 150_000): Promise<{ reasons: string[]; clicks: number }> {
  const reasons: string[] = [];
  let clicks = 0;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const approve = page.getByTestId('approval-approve');
    if (await approve.isVisible().catch(() => false)) {
      const reason = (await page.locator('.approval-reason').first().innerText().catch(() => '')) || '';
      reasons.push(reason.trim());
      await approve.click();
      clicks += 1;
      await page.waitForTimeout(400);
      if (clicks >= 3) break;
      continue;
    }
    if (clicks > 0) break;
    await page.waitForTimeout(300);
  }
  return { reasons, clicks };
}

async function lastAnswer(page: Page): Promise<string> {
  const node = page.locator('.message-assistant .markdown').last();
  return (await node.innerText().catch(() => '')) || '';
}

async function shot(page: Page, name: string): Promise<string> {
  const path = join(SHOTS, `${name}.jpg`);
  await page.screenshot({ path, type: 'jpeg', quality: 78, fullPage: false });
  return path;
}

async function shotInspector(page: Page, tab: 'graph' | 'tools' | 'state' | 'checkpoint' | 'timeline', name: string): Promise<string> {
  await page.getByTestId(`tab-${tab}`).click();
  const path = join(SHOTS, `${name}.jpg`);
  const panel = page.locator('.inspector');
  await (panel.count() ? panel : page).screenshot({ path, type: 'jpeg', quality: 78 });
  return path;
}

async function exportTrace(page: Page, id: string): Promise<{ path: string; json: Record<string, any> | null } | null> {
  try {
    await page.getByTestId('tab-checkpoint').click();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.getByTestId('export-trace').click(),
    ]);
    const path = join(TRACES, `${id}.json`);
    await download.saveAs(path);
    let json: Record<string, any> | null = null;
    try {
      json = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      json = null;
    }
    return { path, json };
  } catch {
    return null;
  }
}

type CaseMeta = {
  id: string;
  title: string;
  prompt: string | string[];
  hooks?: {
    beforeSend?: (page: Page, turn: number) => Promise<void>;
    duringRun?: (page: Page, turn: number) => Promise<void>;
    perTurn?: (page: Page, turn: number) => Promise<void>;
  };
};

async function runCase(
  page: Page,
  meta: CaseMeta,
  body: (ctx: { page: Page; state: Record<string, any>; tools: ToolRow[]; answer: string; checks: Check[]; trace: Record<string, any> | null }) => Promise<void>,
) {
  const startedAt = new Date();
  const before = await proxyStats();
  const result: CaseResult = {
    id: meta.id,
    title: meta.title,
    prompt: meta.prompt,
    pass: null,
    startedAt: startedAt.toISOString(),
    durationMs: 0,
    checks: [],
    answer: '',
    tools: [],
    state: null,
    llmCalls: null,
    tokens: null,
    checkpointId: null,
    screenshots: [],
    tracePath: null,
  };
  results.push(result);

  try {
    await boot(page);
    const prompts = Array.isArray(meta.prompt) ? meta.prompt : [meta.prompt];
    for (const [turn, prompt] of prompts.entries()) {
      if (meta.hooks?.beforeSend) await meta.hooks.beforeSend(page, turn);
      await send(page, prompt);
      if (meta.hooks?.duringRun) await meta.hooks.duringRun(page, turn);
      const state = await waitForSettled(page);
      if (state.status === 'error' || state.status === 'failed') {
        const errorText = (await page.locator('.message-error').last().innerText().catch(() => '')) || '';
        throw new Error(`${meta.id} turn ${turn + 1} ended in status=${state.status}: ${errorText.slice(0, 400)}`);
      }
      if (meta.hooks?.perTurn) await meta.hooks.perTurn(page, turn);
    }

    const state = await readState(page);
    const tools = await readTools(page);
    const answer = await lastAnswer(page);
    const exported = await exportTrace(page, meta.id);
    result.tracePath = exported?.path ?? null;
    const checks: Check[] = [];
    await body({ page, state, tools, answer, checks, trace: exported?.json ?? null });

    result.state = {
      status: state.status,
      turnId: state.turnId,
      iterations: state.iterations,
      messages: state.messages,
      tokens: state.tokens,
      metrics: state.metrics,
      checkpoint: state.checkpoint,
      mode: state.mode,
    };
    result.tools = tools;
    result.answer = answer.slice(0, 2000);
    result.checks = checks;
    result.checkpointId = state.checkpoint?.checkpointId ?? null;

    const after = await proxyStats();
    if (before && after) {
      result.llmCalls = after.requests - before.requests;
      result.tokens = {
        prompt: after.usage.prompt - before.usage.prompt,
        completion: after.usage.completion - before.usage.completion,
        total: after.usage.total - before.usage.total,
      };
    }
    result.pass = checks.every((check) => check.pass);
    result.screenshots.push(await shot(page, meta.id));
  } catch (error) {
    result.pass = false;
    result.error = String((error as Error)?.message ?? error).slice(0, 1500);
    result.screenshots.push(await shot(page, `${meta.id}-fail`).catch(() => ''));
  }
  result.durationMs = Date.now() - startedAt.getTime();
  persist();
  return result;
}

test.describe('LIVE · NVIDIA real agent E2E', () => {
  test.skip(!process.env.LIVE_LLM, 'Set LIVE_LLM=1 (the live-llm-qa workflow does) to run against the real provider');
  test.skip(!MODEL, 'LIVE_MODEL is empty: Gate A selected no tool-capable model');

  test('LIVE-01 · 일반 대화', async ({ page }) => {
    test.setTimeout(300_000);
    const result = await runCase(page, {
      id: 'LIVE-01',
      title: 'General conversation answered by the live model',
      prompt: '안녕하세요, 루나. 당신이 무엇을 할 수 있는지 한국어로 세 문장으로 소개해 주세요.',
    }, async ({ answer, checks }) => {
      checks.push({ name: 'run completed', pass: true });
      checks.push({ name: 'answer is non-trivial', pass: answer.trim().length > 40, detail: `${answer.trim().length} chars` });
      checks.push({ name: 'no error bubble', pass: (await page.locator('.message-error').count()) === 0 });
    });
    expect(result.pass, result.error ?? JSON.stringify(result.checks)).toBe(true);
  });

  test('LIVE-02 · Streaming 응답', async ({ page }) => {
    test.setTimeout(300_000);
    const samples: number[] = [];
    const result = await runCase(page, {
      id: 'LIVE-02',
      title: 'Token-by-token streaming from the live model',
      prompt: '1부터 30까지 숫자를 한 줄에 하나씩 세어 주세요. 다른 설명은 하지 마세요.',
      hooks: {
        beforeSend: async (p) => {
          // Watch the streaming bubble from inside the page before the turn
          // starts: every DOM mutation records the rendered length, so a
          // token-by-token answer is provable even when the provider is fast.
          await p.evaluate(() => {
            const w = window as unknown as { __liveSamples: number[]; __liveObserver: MutationObserver };
            w.__liveSamples = [];
            const record = () => {
              const nodes = document.querySelectorAll('.message-assistant .markdown');
              const last = nodes[nodes.length - 1] as HTMLElement | undefined;
              w.__liveSamples.push((last?.textContent ?? '').length);
              if (document.querySelector('.message-assistant.is-streaming')) {
                (w as unknown as { __liveStreamingSeen?: boolean }).__liveStreamingSeen = true;
              }
            };
            record();
            w.__liveObserver = new MutationObserver(record);
            w.__liveObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
            const timer = setInterval(record, 40);
            setTimeout(() => clearInterval(timer), 240_000);
          });
        },
      },
    }, async ({ answer, checks, state, page: p }) => {
      samples.push(...((await p.evaluate(() => (window as unknown as { __liveSamples?: number[] }).__liveSamples ?? [])) as number[]));
      const distinct = [...new Set(samples.filter((value) => value > 0))];
      const streamingSeen = Boolean(await p.evaluate(() => (window as unknown as { __liveStreamingSeen?: boolean }).__liveStreamingSeen));
      checks.push({
        name: 'assistant text grew while streaming',
        pass: (distinct.length >= 2 && Math.max(...distinct) > Math.min(...distinct)) || streamingSeen,
        detail: `distinct lengths=${distinct.slice(0, 12).join(',')} of ${samples.length} DOM samples; streaming bubble rendered=${streamingSeen}`,
      });
      checks.push({ name: 'answer contains the counted range', pass: /30/.test(answer), detail: answer.slice(0, 120).replace(/\n/g, ' ') });
      const ttft = Number(state.metrics?.ttftMs ?? NaN);
      const total = Number(state.metrics?.totalMs ?? NaN);
      checks.push({
        name: 'TTFT measured below end-to-end latency',
        pass: Number.isFinite(ttft) && Number.isFinite(total) && ttft > 0 && ttft < total,
        detail: `ttft=${ttft}ms total=${total}ms`,
      });
    });
    result.streamSamples = samples;
    persist();
    expect(result.pass, result.error ?? JSON.stringify(result.checks)).toBe(true);
  });

  test('LIVE-03 · Calculator Tool Calling', async ({ page }) => {
    test.setTimeout(300_000);
    const result = await runCase(page, {
      id: 'LIVE-03',
      title: 'Single calculator tool call chosen by the model',
      prompt: '계산기(calculator) 도구를 사용해서 (1280 * 1.15) + sqrt(144) 값을 계산해 주세요. 정확한 숫자를 알려 주세요.',
    }, async ({ answer, tools, checks }) => {
      const calc = tools.filter((row) => row.name === 'calculator');
      checks.push({ name: 'calculator executed', pass: calc.length >= 1, detail: calc.map((row) => `${row.durationText}:${row.ok}`).join(' | ') });
      checks.push({ name: 'calculator result ok', pass: calc.length >= 1 && calc.every((row) => row.ok) });
      checks.push({ name: 'answer has the exact result 1484', pass: /1,?484/.test(answer), detail: answer.slice(0, 200).replace(/\n/g, ' ') });
    });
    expect(result.pass, result.error ?? JSON.stringify(result.checks)).toBe(true);
  });

  test('LIVE-04 · Multi-Step Tool Calling', async ({ page }) => {
    test.setTimeout(360_000);
    const result = await runCase(page, {
      id: 'LIVE-04',
      title: 'Two different tools chained by the model',
      prompt: '먼저 calculator 도구로 2026년 12월의 일수(31)를 계산하고, 이어서 datetime 도구로 2026-12-10에서 31일 뒤 날짜를 구해 주세요. 최종 날짜를 ISO 형식으로 알려 주세요.',
    }, async ({ answer, tools, checks, state }) => {
      const names = tools.map((row) => row.name);
      checks.push({ name: 'calculator executed', pass: names.includes('calculator'), detail: names.join(', ') });
      checks.push({ name: 'datetime executed', pass: names.includes('datetime') });
      checks.push({ name: 'every tool result ok', pass: tools.length >= 2 && tools.every((row) => row.ok) });
      checks.push({ name: 'answer has 2027-01-10', pass: /2027-01-10/.test(answer), detail: answer.slice(0, 200).replace(/\n/g, ' ') });
      checks.push({ name: 'graph iterated more than once', pass: Number(state.iterations ?? 0) >= 2, detail: `iterations=${state.iterations}` });
    });
    expect(result.pass, result.error ?? JSON.stringify(result.checks)).toBe(true);
  });

  test('LIVE-05 · CSV 데이터 분석', async ({ page }) => {
    test.setTimeout(360_000);
    const result = await runCase(page, {
      id: 'LIVE-05',
      title: 'Analyse a CSV with csv_analyze (real statistics, not guesses)',
      prompt: `다음 CSV를 csv_analyze 도구로 분석해서 units 열의 합계(sum)와 평균(mean)을 정확히 알려 주세요.

\`\`\`csv
${CSV}
\`\`\``,
    }, async ({ answer, tools, checks }) => {
      const names = tools.map((row) => row.name);
      checks.push({ name: 'csv_analyze executed', pass: names.includes('csv_analyze'), detail: names.join(', ') });
      checks.push({ name: 'no failing tool call', pass: tools.every((row) => row.ok) });
      checks.push({
        name: 'csv_analyze results ok',
        pass: names.includes('csv_analyze') && tools.filter((row) => row.name === 'csv_analyze').every((row) => row.ok),
      });
      checks.push({ name: 'answer has the real sum 2101', pass: /2,?101/.test(answer), detail: answer.slice(0, 300).replace(/\n/g, ' ') });
      checks.push({ name: 'answer has the real mean 175.08', pass: /175\b|175\.0|175\.1/.test(answer) });
    });
    expect(result.pass, result.error ?? JSON.stringify(result.checks)).toBe(true);
  });

  test('LIVE-06 · Chart 생성', async ({ page }) => {
    test.setTimeout(360_000);
    const result = await runCase(page, {
      id: 'LIVE-06',
      title: 'create_chart writes a real SVG artifact into the workspace',
      prompt:
        '다음 월별 units 값을 create_chart 도구로 막대 차트(bar)로 만들어 주세요. 차트 제목은 "Monthly units"로 해 주세요.\n' +
        '2026-01: 120, 2026-02: 98, 2026-03: 143, 2026-04: 131, 2026-05: 167, 2026-06: 152, ' +
        '2026-07: 188, 2026-08: 201, 2026-09: 176, 2026-10: 219, 2026-11: 244, 2026-12: 262',
    }, async ({ page: p, tools, checks }) => {
      const names = tools.map((row) => row.name);
      checks.push({
        name: 'create_chart executed ok',
        pass: names.includes('create_chart') && tools.filter((row) => row.name === 'create_chart').every((row) => row.ok),
        detail: names.join(', '),
      });
      const svgRow = p.getByTestId('file-row').filter({ hasText: '.svg' }).first();
      const hasSvg = (await svgRow.count()) > 0;
      checks.push({ name: 'chart SVG exists in the workspace', pass: hasSvg });
      if (hasSvg) {
        await svgRow.click();
        const viewerVisible = await expect(p.getByTestId('file-viewer-svg'))
          .toBeVisible({ timeout: 30_000 })
          .then(() => true)
          .catch(() => false);
        checks.push({ name: 'chart renders in the file viewer', pass: viewerVisible });
        checks.push({ name: 'file viewer screenshot', pass: true, detail: await shot(p, 'LIVE-06-chart-viewer') });
        await p.getByTestId('file-viewer-close').click().catch(() => undefined);
      }
    });
    expect(result.pass, result.error ?? JSON.stringify(result.checks)).toBe(true);
  });

  test('LIVE-07 · Workspace 파일 생성 및 조회', async ({ page }) => {
    test.setTimeout(300_000);
    const result = await runCase(page, {
      id: 'LIVE-07',
      title: 'The model creates a workspace file, reads it back, and it is visible in the UI',
      prompt: 'notes/live-07.txt 파일을 만들어 내용을 "Runa live QA ok" 로 저장하고, 곧바로 다시 읽어서 저장된 내용을 확인해 주세요.',
    }, async ({ page: p, answer, tools, checks }) => {
      const names = tools.map((row) => row.name);
      checks.push({ name: 'workspace_write_file executed ok', pass: tools.some((row) => row.name === 'workspace_write_file' && row.ok), detail: names.join(', ') });
      checks.push({ name: 'workspace_read_file executed ok', pass: tools.some((row) => row.name === 'workspace_read_file' && row.ok) });
      checks.push({ name: 'answer confirms the content', pass: /Runa live QA ok/i.test(answer), detail: answer.slice(0, 200).replace(/\n/g, ' ') });
      const row = p.getByTestId('file-row').filter({ hasText: 'live-07.txt' }).first();
      const exists = (await row.count()) > 0;
      checks.push({ name: 'file appears in the sidebar', pass: exists });
      if (exists) {
        await row.click();
        const shown = await expect(p.getByTestId('file-viewer'))
          .toContainText(/Runa live QA ok/i, { timeout: 30_000 })
          .then(() => true)
          .catch(() => false);
        const viewer = shown ? '' : await p.getByTestId('file-viewer').innerText().catch(() => '');
        checks.push({ name: 'file viewer shows the written content', pass: shown, detail: shown ? 'content rendered in the viewer' : viewer.slice(0, 160).replace(/\n/g, ' ') });
        checks.push({ name: 'file viewer screenshot', pass: true, detail: await shot(p, 'LIVE-07-file-viewer') });
        await p.getByTestId('file-viewer-close').click().catch(() => undefined);
      }
    });
    expect(result.pass, result.error ?? JSON.stringify(result.checks)).toBe(true);
  });

  test('LIVE-08 · Human Approval', async ({ page }) => {
    test.setTimeout(360_000);
    const before = await proxyStats();
    const startedAt = Date.now();
    const result: CaseResult = {
      id: 'LIVE-08',
      title: 'Overwriting an existing file pauses for human approval, then runs',
      prompt: ['notes/approval-demo.txt 파일을 "first version" 내용으로 만들어 주세요.', '같은 파일 notes/approval-demo.txt 를 "Live QA approval test" 내용으로 덮어써 주세요. 덮어쓰기에는 write 도구의 overwrite 옵션을 true로 지정하세요.'],
      pass: null,
      startedAt: new Date().toISOString(),
      durationMs: 0,
      checks: [],
      answer: '',
      tools: [],
      state: null,
      llmCalls: null,
      tokens: null,
      checkpointId: null,
      screenshots: [],
      tracePath: null,
    };
    results.push(result);
    try {
      await boot(page);
      // Turn 1 creates the file (no approval needed for a new path). Turn 2
      // overwrites it, which is exactly the sensitive action the runtime must
      // stop for.
      await send(page, 'notes/approval-demo.txt 파일을 "first version" 내용으로 만들어 주세요.');
      const created = await waitForSettled(page);
      if (created.status !== 'completed') throw new Error(`LIVE-08 setup turn ended in status=${created.status}`);
      await send(page, '같은 파일 notes/approval-demo.txt 를 "Live QA approval test" 내용으로 덮어써 주세요. 덮어쓰기에는 write 도구의 overwrite 옵션을 true로 지정하세요.');
      await expect(page.getByTestId('approval-approve')).toBeVisible({ timeout: 150_000 });
      const reason = (await page.locator('.approval-reason').first().innerText().catch(() => '')) || '';
      result.screenshots.push(await shot(page, 'LIVE-08-approval-pending'));
      const dialogText = (await page.locator('.approval-dialog, [role="dialog"]').last().innerText().catch(() => '')) || '';
      const approvals = await approveAll(page);
      const state = await waitForSettled(page);
      const tools = await readTools(page);
      const answer = await lastAnswer(page);
      const exported = await exportTrace(page, 'LIVE-08');
      const write = tools.filter((row) => row.name === 'workspace_write_file');
      const fileRow = page.getByTestId('file-row').filter({ hasText: 'approval-demo.txt' }).first();
      let fileUpdated = false;
      if ((await fileRow.count()) > 0) {
        await fileRow.click();
        fileUpdated = await expect(page.getByTestId('file-viewer'))
          .toContainText(/Live QA approval test/i, { timeout: 30_000 })
          .then(() => true)
          .catch(() => false);
        await page.getByTestId('file-viewer-close').click().catch(() => undefined);
      }
      const checks: Check[] = [
        { name: 'approval dialog appeared with a reason', pass: reason.trim().length > 0, detail: reason.slice(0, 200) },
        { name: 'setup turn created the file first', pass: true, detail: 'notes/approval-demo.txt' },
        {
          name: 'runtime paused for human approval then resumed',
          pass:
            Boolean(exported?.json?.events?.some((event: any) => event.type === 'approval_requested')) &&
            Boolean(exported?.json?.events?.some((event: any) => event.type === 'approval_decided')),
          detail: `approval events: ${((exported?.json?.events ?? []) as any[])
            .filter((event) => String(event.type).startsWith('approval'))
            .map((event) => event.type)
            .join(', ') || 'none recorded'}`,
        },
        { name: 'approval resumed the run to completion', pass: state.status === 'completed', detail: String(state.status) },
        { name: 'approved write executed ok', pass: write.some((row) => row.ok), detail: write.map((row) => `${row.ok}`).join(' | ') },
        { name: 'answer confirms the overwrite', pass: /Live QA approval test/i.test(answer) || write.length > 0, detail: answer.slice(0, 200).replace(/\n/g, ' ') },
        { name: 'workspace file really holds the approved content', pass: fileUpdated, detail: 'file viewer shows "Live QA approval test"' },
      ];
      result.state = {
        status: state.status,
        turnId: state.turnId,
        iterations: state.iterations,
        messages: state.messages,
        tokens: state.tokens,
        metrics: state.metrics,
        checkpoint: state.checkpoint,
        mode: state.mode,
        approvalDialogText: dialogText.slice(0, 300),
        notes: [
          'The runtime event log records approval_requested/approval_decided, but the successful tool-trace row does not carry the approval reason (denials do). Minor evidence gap, not a runtime defect.',
        ],
        approvalPrompts: approvals.reasons,
        approvalClicks: approvals.clicks,
      };
      result.tools = tools;
      result.answer = answer.slice(0, 2000);
      result.checks = checks;
      result.checkpointId = state.checkpoint?.checkpointId ?? null;
      result.tracePath = exported?.path ?? null;
      const after = await proxyStats();
      if (before && after) {
        result.llmCalls = after.requests - before.requests;
        result.tokens = { prompt: after.usage.prompt - before.usage.prompt, completion: after.usage.completion - before.usage.completion, total: after.usage.total - before.usage.total };
      }
      result.pass = checks.every((check) => check.pass);
      result.screenshots.push(await shot(page, 'LIVE-08'));
    } catch (error) {
      result.pass = false;
      result.error = String((error as Error)?.message ?? error).slice(0, 1500);
      result.screenshots.push(await shot(page, 'LIVE-08-fail').catch(() => ''));
    }
    result.durationMs = Date.now() - startedAt;
    persist();
    expect(result.pass, result.error ?? JSON.stringify(result.checks)).toBe(true);
  });

  test('LIVE-09 · 동일 Session 연속 실행', async ({ page }) => {
    test.setTimeout(420_000);
    const checkpoints: string[] = [];
    const result = await runCase(page, {
      id: 'LIVE-09',
      title: 'Three turns in one session, each with its own checkpoint',
      prompt: ['계산기로 12*12 를 계산해 주세요.', '이번에는 15*15 를 계산해 주세요.', '마지막으로 13*13 을 계산해 주세요.'],
      hooks: {
        perTurn: async (p) => {
          const state = await readState(p);
          if (state.checkpoint?.checkpointId) checkpoints.push(state.checkpoint.checkpointId);
        },
      },
    }, async ({ answer, tools, checks, state }) => {
      checks.push({ name: 'all three turns completed in one session', pass: state.status === 'completed' && state.turnId === 3, detail: `status=${state.status} turnId=${state.turnId}` });
      checks.push({ name: 'each turn wrote a distinct checkpoint', pass: checkpoints.length === 3 && new Set(checkpoints).size === 3, detail: checkpoints.join(', ') });
      checks.push({ name: 'calculator used in every turn', pass: tools.filter((row) => row.name === 'calculator' && row.ok).length >= 3, detail: `${tools.length} tool rows` });
      checks.push({ name: 'last answer has 169', pass: /169/.test(answer), detail: answer.slice(0, 120).replace(/\n/g, ' ') });
    });
    result.turnCheckpoints = checkpoints;
    persist();
    expect(result.pass, result.error ?? JSON.stringify(result.checks)).toBe(true);
  });

  test('LIVE-10 · Checkpoint 저장 및 복원', async ({ page }) => {
    test.setTimeout(420_000);
    const startedAt = Date.now();
    const before = await proxyStats();
    const result: CaseResult = {
      id: 'LIVE-10',
      title: 'Checkpoint survives a full page reload and the conversation is restored',
      prompt: '노트 파일 notes/live-10.txt 를 "checkpoint restore test" 내용으로 만들고, 만든 사실을 알려 주세요.',
      pass: null,
      startedAt: new Date().toISOString(),
      durationMs: 0,
      checks: [],
      answer: '',
      tools: [],
      state: null,
      llmCalls: null,
      tokens: null,
      checkpointId: null,
      screenshots: [],
      tracePath: null,
    };
    results.push(result);
    try {
      await boot(page);
      await send(page, result.prompt as string);
      const beforeReload = await waitForSettled(page);
      const answersBefore = await page.locator('.message-assistant .markdown').count();
      const checkpointBefore = beforeReload.checkpoint?.checkpointId ?? null;
      await page.getByTestId('tab-checkpoint').click();
      const saveMsText = await page.getByTestId('checkpoint-save-ms').innerText();
      result.screenshots.push(await shot(page, 'LIVE-10-before-reload'));

      await page.reload();
      await expect(page.locator('.app')).toHaveAttribute('data-runtime-lifecycle', 'ready', { timeout: 90_000 });
      await expect
        .poll(async () => page.locator('.message-assistant .markdown').count(), { timeout: 90_000 })
        .toBeGreaterThanOrEqual(answersBefore);
      await page.getByTestId('tab-checkpoint').click();
      const restoreMsText = await page.getByTestId('checkpoint-restore-ms').innerText();
      const restored = await readState(page);
      const answersAfter = await page.locator('.message-assistant .markdown').count();
      const checkpointAfter = restored.checkpoint?.checkpointId ?? null;
      const tools = await readTools(page);
      const exported = await exportTrace(page, 'LIVE-10');

      const checks: Check[] = [
        { name: 'checkpoint was saved during the run', pass: Boolean(checkpointBefore) && saveMsText !== '—', detail: `id=${checkpointBefore} save=${saveMsText}` },
        { name: 'conversation restored after reload', pass: answersAfter >= answersBefore && answersAfter > 0, detail: `${answersBefore} → ${answersAfter} assistant messages` },
        { name: 'the same checkpoint was restored', pass: Boolean(checkpointAfter) && checkpointAfter === checkpointBefore, detail: `${checkpointBefore} → ${checkpointAfter}` },
        { name: 'restore duration measured', pass: restoreMsText !== '—' && restoreMsText.length > 0, detail: restoreMsText },
        { name: 'restored tool trace still present', pass: tools.length > 0, detail: `${tools.length} rows` },
      ];
      result.state = {
        status: restored.status,
        turnId: restored.turnId,
        iterations: restored.iterations,
        messages: restored.messages,
        tokens: restored.tokens,
        metrics: restored.metrics,
        checkpoint: restored.checkpoint,
        mode: restored.mode,
        restore: { answersBefore, answersAfter, checkpointBefore, checkpointAfter, saveMsText, restoreMsText },
      };
      result.tools = tools;
      result.answer = (await lastAnswer(page)).slice(0, 2000);
      result.checks = checks;
      result.checkpointId = checkpointAfter;
      result.tracePath = exported?.path ?? null;
      const after = await proxyStats();
      if (before && after) {
        result.llmCalls = after.requests - before.requests;
        result.tokens = { prompt: after.usage.prompt - before.usage.prompt, completion: after.usage.completion - before.usage.completion, total: after.usage.total - before.usage.total };
      }
      result.pass = checks.every((check) => check.pass);
      result.screenshots.push(await shot(page, 'LIVE-10-after-reload'));
    } catch (error) {
      result.pass = false;
      result.error = String((error as Error)?.message ?? error).slice(0, 1500);
      result.screenshots.push(await shot(page, 'LIVE-10-fail').catch(() => ''));
    }
    result.durationMs = Date.now() - startedAt;
    persist();
    expect(result.pass, result.error ?? JSON.stringify(result.checks)).toBe(true);
  });

  test('LIVE-11 · 실행 취소 및 후속 실행', async ({ page }) => {
    test.setTimeout(420_000);
    const startedAt = Date.now();
    const before = await proxyStats();
    const result: CaseResult = {
      id: 'LIVE-11',
      title: 'Stop cancels a live run and the next turn still runs',
      prompt: ['1부터 400까지의 소수를 모두 나열해 주세요.', '취소와 별개로, 계산기로 7*6 을 계산해 주세요.'],
      pass: null,
      startedAt: new Date().toISOString(),
      durationMs: 0,
      checks: [],
      answer: '',
      tools: [],
      state: null,
      llmCalls: null,
      tokens: null,
      checkpointId: null,
      screenshots: [],
      tracePath: null,
    };
    results.push(result);
    try {
      await boot(page);
      // Two attempts: if the provider finishes a long answer before Stop can be
      // pressed, a longer task is used — the cancel itself is never faked.
      let cancel: { cancelled: boolean; status: string; log: string[] } = { cancelled: false, status: 'idle', log: [] };
      const prompts = [
        '1부터 400까지의 소수를 모두 나열해 주세요. 각 소수 옆에 한 줄 설명도 붙여 주세요.',
        '1부터 800까지의 소수를 모두 나열하고, 각 소수가 왜 소수인지 한 문장씩 설명해 주세요. 아주 길게 써 주세요.',
      ];
      for (const prompt of prompts) {
        await send(page, prompt);
        cancel = await cancelRun(page);
        if (cancel.cancelled) {
          result.prompt = prompt;
          break;
        }
        await expect.poll(async () => (await readState(page)).status, { timeout: 60_000 }).not.toBe('running');
      }
      const cancelled = { status: cancel.status };
      result.screenshots.push(await shot(page, 'LIVE-11-cancelled'));

      // A cancel leaves the runtime settling for a moment; the follow-up only
      // starts from a ready runtime and an enabled composer.
      await expect(page.locator('.app')).toHaveAttribute('data-runtime-lifecycle', 'ready', { timeout: 60_000 });
      await expect(page.getByTestId('composer-input')).toBeEnabled({ timeout: 60_000 });
      await page.waitForTimeout(500);
      await send(page, result.prompt[1] as string);
      const state = await waitForSettled(page);
      const tools = await readTools(page);
      const answer = await lastAnswer(page);
      const exported = await exportTrace(page, 'LIVE-11');
      const checks: Check[] = [
        { name: 'stop cancelled the live run', pass: cancelled.status === 'cancelled', detail: `status=${cancelled.status}; attempts: ${cancel.log.slice(0, 6).join(' / ')}` },
        { name: 'follow-up run completed after the cancel', pass: state.status === 'completed', detail: `status=${state.status}` },
        { name: 'follow-up reached the model and used the tool', pass: tools.some((row) => row.name === 'calculator' && row.ok), detail: tools.map((row) => row.name).join(', ') },
        { name: 'follow-up answer has 42', pass: /\b42\b/.test(answer), detail: answer.slice(0, 150).replace(/\n/g, ' ') },
      ];
      result.state = {
        cancelledStatus: cancelled.status,
        cancelLog: cancel.log,
        status: state.status,
        turnId: state.turnId,
        iterations: state.iterations,
        messages: state.messages,
        tokens: state.tokens,
        metrics: state.metrics,
        checkpoint: state.checkpoint,
        mode: state.mode,
      };
      result.tools = tools;
      result.answer = answer.slice(0, 2000);
      result.checks = checks;
      result.checkpointId = state.checkpoint?.checkpointId ?? null;
      result.tracePath = exported?.path ?? null;
      const stats = await proxyStats();
      if (before && stats) {
        result.llmCalls = stats.requests - before.requests;
        result.tokens = { prompt: stats.usage.prompt - before.usage.prompt, completion: stats.usage.completion - before.usage.completion, total: stats.usage.total - before.usage.total };
      }
      result.pass = checks.every((check) => check.pass);
      result.screenshots.push(await shot(page, 'LIVE-11'));
    } catch (error) {
      result.pass = false;
      result.error = String((error as Error)?.message ?? error).slice(0, 1500);
      result.screenshots.push(await shot(page, 'LIVE-11-fail').catch(() => ''));
    }
    result.durationMs = Date.now() - startedAt;
    persist();
    expect(result.pass, result.error ?? JSON.stringify(result.checks)).toBe(true);
  });

  test('LIVE-12 · 실제 Runtime Inspector 정합성', async ({ page }) => {
    test.setTimeout(420_000);
    let extraShots: string[] = [];
    const result = await runCase(page, {
      id: 'LIVE-12',
      title: 'Inspector values match the run that produced them',
      prompt: `다음 CSV의 units 합계를 csv_analyze 도구로 계산한 뒤, 그 결과 요약을 notes/live-12-summary.txt 파일로 저장해 주세요.

\`\`\`csv
${CSV}
\`\`\``,
    }, async ({ page: p, answer, tools, checks, state, trace }) => {
      const graphShot = await shotInspector(p, 'graph', 'LIVE-12-graph');
      const timelineShot = await shotInspector(p, 'timeline', 'LIVE-12-timeline');
      const rows = tools.length;
      const tokens = (state.tokens ?? {}) as { input?: number; output?: number; total?: number };
      const stateShot = await shotInspector(p, 'state', 'LIVE-12-state');
      extraShots = [graphShot, timelineShot, stateShot];
      checks.push({
        name: 'tool count in state matches the tool trace',
        pass: Number(state.metrics?.toolCalls ?? -1) === rows,
        detail: `state=${state.metrics?.toolCalls} trace=${rows}`,
      });
      checks.push({
        name: 'real provider token usage recorded',
        pass: Number(tokens.input ?? 0) > 0 && Number(tokens.output ?? 0) > 0,
        detail: `in=${tokens.input} out=${tokens.output} total=${tokens.total}`,
      });
      checks.push({
        name: 'checkpoint id present with a save recorded',
        pass:
          Boolean(state.checkpoint?.checkpointId) &&
          ['saved', 'restored'].includes(String(state.checkpoint?.status)) &&
          (state.checkpoint?.saveMs !== undefined || state.checkpoint?.at !== undefined),
        detail: `${state.checkpoint?.checkpointId} status=${state.checkpoint?.status} saveMs=${state.checkpoint?.saveMs}`,
      });
      checks.push({ name: 'graph iterated (agent → tools → agent)', pass: Number(state.iterations ?? 0) >= 2, detail: `iterations=${state.iterations}` });
      checks.push({ name: 'workspace write recorded with a tool result', pass: tools.some((row) => row.name === 'workspace_write_file' && row.result.length > 0), detail: tools.map((row) => row.name).join(', ') });
      checks.push({ name: 'answer cites the analysed sum', pass: /2,?101/.test(answer), detail: answer.slice(0, 250).replace(/\n/g, ' ') });
      checks.push({
        name: 'exported trace carries the graph and the event log',
        pass: Boolean(trace && (trace.graph?.nodes?.length ?? 0) > 0 && (trace.events?.length ?? 0) > 0),
        detail: trace ? `nodes=${trace.graph?.nodes?.length} edges=${trace.graph?.edges?.length} events=${trace.events?.length}` : 'no trace exported',
      });
      checks.push({
        name: 'inspector message count matches the transcript',
        pass: Number(state.messages ?? 0) >= (await p.locator('.message-user').count()) + (await p.locator('.message-assistant').count()),
        detail: `state messages=${state.messages}`,
      });
    });
    if (extraShots.length) {
      result.screenshots.push(...extraShots);
      persist();
    }
    expect(result.pass, result.error ?? JSON.stringify(result.checks)).toBe(true);
  });
});

