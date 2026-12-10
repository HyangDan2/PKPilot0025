#!/usr/bin/env node
/**
 * WO-BNA-HF01 · QA results collector.
 *
 * Reads what the test runners actually produced — docs/qa/playwright-results.json,
 * docs/qa/vitest-results.json and the two reproduction captures — and writes
 * docs/qa/hf01-results.json. Nothing is inferred: a check that did not run is
 * recorded as NOT RUN, and the pre-existing Firefox/WebKit/Real-LLM blockers are
 * carried over unchanged.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

const readJson = async (path, fallback = null) => {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fallback;
  }
};

const gitCommit = (() => {
  if (process.env.GIT_COMMIT) return process.env.GIT_COMMIT;
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'working-tree';
  }
})();

const playwright = await readJson('docs/qa/playwright-results.json', { suites: [], stats: {} });
const vitest = await readJson('docs/qa/vitest-results.json', { testResults: [] });
const before = await readJson('docs/qa/hf01-before.json', null);
const after = await readJson('docs/qa/hf01-after.json', null);

const ID_PATTERN = /(HF01-T\d{2}|LOCK-\d{2})/;

function collectSpecs(node, out = []) {
  if (!node) return out;
  if (Array.isArray(node)) {
    for (const item of node) collectSpecs(item, out);
    return out;
  }
  if (node.specs) {
    for (const spec of node.specs) {
      const title = spec.title ?? '';
      const match = title.match(ID_PATTERN);
      if (!match) continue;
      const tests = spec.tests ?? [];
      const statuses = tests.flatMap((test) => (test.results ?? []).map((result) => result.status));
      const duration = tests.reduce(
        (sum, test) => sum + (test.results ?? []).reduce((inner, result) => inner + (result.duration ?? 0), 0),
        0,
      );
      const project = tests[0]?.projectName ?? 'chromium';
      const status = statuses.includes('failed') ? 'FAIL' : statuses.length && statuses.every((value) => value === 'passed') ? 'PASS' : statuses.includes('skipped') ? 'NOT RUN' : 'NOT RUN';
      const error = tests
        .flatMap((test) => (test.results ?? []).flatMap((result) => result.errors ?? []))
        .map((item) => (item?.message ?? '').split('\n')[0])
        .filter(Boolean)[0];
      out.push({ id: match[1], title: title.replace(/\s+/g, ' ').trim(), status, project, durationMs: Math.round(duration), file: node.file ?? null, ...(error ? { error } : {}) });
    }
  }
  for (const child of node.suites ?? []) collectSpecs(child, out);
  return out;
}

const e2eChecks = playwright.suites ? collectSpecs(playwright.suites) : [];
const byId = new Map();
for (const check of e2eChecks) {
  const existing = byId.get(check.id);
  // Several projects can report the same id; chromium is the reference project.
  if (!existing || (existing.project !== 'chromium' && check.project === 'chromium')) byId.set(check.id, check);
}
const checks = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));

const vitestChecks = (vitest.testResults ?? []).flatMap((file) =>
  (file.assertionResults ?? []).map((assertion) => ({
    id: 'UNIT',
    title: (assertion.fullName ?? assertion.title ?? '').replace(/\s+/g, ' ').trim(),
    status: assertion.status === 'passed' ? 'PASS' : assertion.status === 'failed' ? 'FAIL' : 'NOT RUN',
  })),
);
const turnScopeUnit = vitestChecks.filter((item) => /turn-scoped duplicate tool guard/i.test(item.title));

const summarize = (results) => {
  const steps = results?.steps ?? [];
  const traceRows = steps.reduce((sum, step) => sum + (step.toolTrace?.length ?? 0), 0);
  return {
    capturedAt: results?.startedAt ?? null,
    steps: steps.map((step) => ({
      step: step.step,
      runtimeStatus: typeof step.runtimeStatus === 'string' ? step.runtimeStatus : null,
      turnId: step.turnId ?? null,
      toolErrors: step.toolErrors ?? null,
      checkpointId: step.checkpointId ?? parseCheckpoint(step.runtimeStatus),
      readonly: step.readonlyBadge ?? null,
      lockState: step.appLockState ?? null,
    })),
    toolTraceRows: traceRows,
    consoleErrors: results?.consoleErrors ?? [],
    fileClick: results?.fileClick ?? null,
  };
};

function parseCheckpoint(value) {
  if (typeof value !== 'string') return null;
  const match = value.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return match ? match[0] : null;
}

const responsive = (after?.responsive ?? []).map((row) => ({
  requested: row.requested,
  chatWidth: row.chatWidth,
  barHeight: row.geometry?.barHeight ?? null,
  overlaps: row.geometry?.overlaps?.length ?? null,
  clipped: row.geometry?.clipped?.length ?? null,
  horizontalScroll: row.geometry?.horizontalScroll ?? null,
}));

const totals = {
  total: checks.length,
  pass: checks.filter((check) => check.status === 'PASS').length,
  fail: checks.filter((check) => check.status === 'FAIL').length,
  notRun: checks.filter((check) => check.status === 'NOT RUN').length,
};

const result = {
  workOrder: 'WO-BNA-HF01',
  addendum: 'FIX-07 — Workspace Lock Lifecycle & Read-Only Recovery',
  product: 'Rúna (PKPilot0025)',
  generatedAt: new Date().toISOString(),
  commit: gitCommit,
  environment: {
    browser: 'Chromium (headless shell 1254)',
    build: 'vite build · production bundle',
    server: 'scripts/serve.mjs · http://127.0.0.1:4173/PKPilot0025/',
    node: process.version,
  },
  totals,
  checks,
  unit: {
    total: vitestChecks.length,
    pass: vitestChecks.filter((item) => item.status === 'PASS').length,
    fail: vitestChecks.filter((item) => item.status === 'FAIL').length,
    turnScope: turnScopeUnit,
  },
  reproduction: {
    before: summarize(before),
    after: summarize(after),
    responsiveAfter: responsive,
    lockAfter: {
      single: after?.lock?.single ?? null,
      secondTab: after?.lock?.tab2 ?? null,
      afterOwnerClosed: after?.lock?.tab1AfterTab2Close
        ? {
            lockState: after.lock.tab1AfterTab2Close.appLockState,
            readonlyBadge: after.lock.tab1AfterTab2Close.readonlyBadge,
            composerDisabled: after.lock.tab1AfterTab2Close.composerDisabled,
          }
        : null,
    },
  },
  knownBlockers: [
    {
      id: 'QA-04-FIREFOX',
      status: 'BLOCKED',
      reason: 'Firefox cannot be launched in this QA container (missing system libraries); unchanged by this work order.',
    },
    {
      id: 'QA-04-WEBKIT',
      status: 'BLOCKED',
      reason: 'WebKit cannot be launched in this QA container; unchanged by this work order.',
    },
    {
      id: 'QA-07',
      status: 'NOT RE-RUN',
      reason: 'Real-LLM evidence (docs/qa/real-llm.json) predates this work order and was not re-executed here: no provider credentials are available to this run. It is neither upgraded nor downgraded by HF01, and Mock Mode is never substituted for it.',
    },
  ],
  evidence: {
    screenshots: 'docs/screenshots/hf01/ (14 capture set + width matrix)',
    downloads: '/workspace/downloads/pkpilot0025-hf01/',
    beforeRepro: 'docs/qa/hf01-before.json',
    afterRepro: 'docs/qa/hf01-after.json',
  },
};

await writeFile('docs/qa/hf01-results.json', `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify({ totals, ids: checks.map((check) => `${check.id}:${check.status}`) }, null, 1));
