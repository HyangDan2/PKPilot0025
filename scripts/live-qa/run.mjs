/**
 * Orchestrator for `PKPilot0025-WO-LIVE-01`.
 *
 * One process tree so the QA proxy, the browser phases and the evidence all
 * live inside the same job step:
 *   proxy → Gate A → Gate B (Playwright) → Gate C (benchmark) → charts → report → leak scan
 *
 * Each phase is isolated: a failing Gate B does not stop Gate C, and the report
 * always reflects what actually ran. Exit code expresses harness health, not QA
 * findings — findings are in the report and the artefacts.
 */
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import os from 'node:os';

const OUT = process.env.LIVE_OUT ?? 'docs/qa/nvidia-live';
const PROXY_PORT = process.env.LIVE_PROXY_PORT ?? '4180';
const PROXY_URL = `http://127.0.0.1:${PROXY_PORT}`;
const PROVIDER_BASE = `${PROXY_URL}/v1`;
const MODEL = process.env.LIVE_MODEL ?? '';
const KEY = process.env.NVIDIA_API_KEY ?? '';

await mkdir(OUT, { recursive: true });
await mkdir(join(OUT, 'screenshots'), { recursive: true });
await mkdir(join(OUT, 'traces'), { recursive: true });
await mkdir(join(OUT, 'charts'), { recursive: true });

const runUrl = process.env.GITHUB_RUN_ID
  ? `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${process.env.GITHUB_REPOSITORY ?? ''}/actions/runs/${process.env.GITHUB_RUN_ID}`
  : 'local rehearsal';

const pkg = JSON.parse(await readFile('package.json', 'utf8'));
let localSha = '';
try {
  const { execSync } = await import('node:child_process');
  localSha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
} catch {
  localSha = '';
}
const environment = {
  kind: 'nvidia-live-qa/environment',
  generatedAt: new Date().toISOString(),
  commitSha: process.env.GITHUB_SHA ?? localSha,
  ref: process.env.GITHUB_REF_NAME ?? 'local',
  runUrl,
  runAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
  runner: {
    os: os.platform(),
    release: os.release(),
    arch: os.arch(),
    cpus: os.cpus().length,
    memoryGb: Math.round((os.totalmem() / 1073741824) * 10) / 10,
    host: process.env.RUNNER_NAME ?? os.hostname(),
    cloud: process.env.RUNNER_ENVIRONMENT ?? 'github-hosted',
    image: process.env.ImageOS ?? 'unknown',
    note: 'ubuntu-latest now resolves to 26.04, where the pinned @playwright/test 1.56.1 refuses to install a browser; the job pins ubuntu-24.04 instead.',
    paidRunner: false,
  },
  node: process.version,
  product: { name: pkg.name, version: pkg.version, langgraph: pkg.dependencies['@langchain/langgraph'], react: pkg.dependencies.react },
  playwright: process.env.PLAYWRIGHT_VERSION ?? null,
  provider: { baseUrl: 'https://integrate.api.nvidia.com/v1', secretConfigured: Boolean(KEY), secretLength: KEY ? KEY.length : 0 },
  qaProxy: { url: PROVIDER_BASE, bind: `127.0.0.1:${PROXY_PORT}`, bundledInProduct: false, credentialInBrowser: false },
  limits: {
    workflowTimeoutMinutes: process.env.LIVE_TIMEOUT_MINUTES ?? '60',
    proxyMaxCalls: process.env.LIVE_MAX_CALLS ?? '500',
    proxyMaxMinutes: Number(process.env.LIVE_MAX_MS ?? 40 * 60_000) / 60_000,
    maxIterationsPerRun: 8,
  },
  build: { command: 'npm run build', output: 'dist', servedAt: '/PKPilot0025/app/' },
};
await writeFile(join(OUT, 'environment.json'), JSON.stringify(environment, null, 2));

if (!KEY) {
  console.error('[run] NVIDIA_API_KEY is not available to this run. The workflow must expose the secret as an environment variable.');
  const gateA = { kind: 'nvidia-live-qa/gate-a', fatal: 'NVIDIA_API_KEY missing', checks: { authentication: { status: 'FAIL', detail: 'secret not available in the runner' } }, connection: { direct: { verdict: 'NOT RUN' } }, models: { selected: null }, gateA: { pass: false } };
  await writeFile(join(OUT, 'gate-a.json'), JSON.stringify(gateA, null, 2));
  await writeFile(
    'NVIDIA_LIVE_QA_RESULTS.json',
    JSON.stringify({ kind: 'nvidia-live-qa/results', generatedAt: new Date().toISOString(), verdicts: { nvidiaAuthentication: 'FAIL', final: 'FAIL' }, fatal: 'NVIDIA_API_KEY missing' }, null, 2),
  );
  await writeFile(
    'NVIDIA_LIVE_QA_REPORT.md',
    '# NVIDIA Live LLM QA — Rúna (PKPilot0025)\n\n**Result: NOT RUN.** The workflow could not see the `NVIDIA_API_KEY` secret, so no live call was attempted. Add the repository secret and re-run `gh workflow run live-llm-qa.yml --ref beta`.\n',
  );
  process.exit(2);
}

function run(command, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: 'inherit', env: { ...process.env, ...(options.env ?? {}) } });
    child.on('close', (code, signal) => resolve({ code: code ?? (signal ? 1 : 0), signal }));
    child.on('error', (error) => resolve({ code: 127, error: String(error?.message ?? error) }));
  });
}

async function waitForProxy(timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${PROXY_URL}/__stats`);
      if (response.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

const phases = {};

// ---- runner metadata for the report
try {
  const pw = await run('npx', ['playwright', '--version'], {});
  phases.playwright = pw.code === 0 ? 'ok' : 'missing';
} catch {
  phases.playwright = 'missing';
}

// ---- QA proxy
console.log('[run] starting the loopback QA proxy');
const proxyLog = join(OUT, 'proxy.log');
const proxy = spawn('node', ['scripts/live-qa/proxy.mjs'], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, LIVE_PROXY_PORT: PROXY_PORT, LIVE_PROXY_SUMMARY: join(OUT, 'proxy-summary.json') },
});
const logChunks = [];
proxy.stdout.on('data', (chunk) => logChunks.push(chunk));
proxy.stderr.on('data', (chunk) => logChunks.push(chunk));
const proxyExited = new Promise((resolve) => proxy.on('close', resolve));
const proxyUp = await waitForProxy();
if (!proxyUp) {
  console.error('[run] QA proxy did not start; continuing will fail Gate B. See docs/qa/nvidia-live/proxy.log');
}
phases.proxy = proxyUp ? 'up' : 'failed';

// ---- Gate A
console.log('\n[run] Gate A — connectivity');
const gateAExit = await run('node', ['scripts/live-qa/gate-a.mjs'], { env: { LIVE_OUT: OUT, LIVE_PROXY_PORT: PROXY_PORT } });
let gateA = null;
try {
  gateA = JSON.parse(await readFile(join(OUT, 'gate-a.json'), 'utf8'));
} catch {
  gateA = null;
}
phases.gateA = gateA?.gateA?.pass ? 'PASS' : 'FAIL';
if (gateA?.gateA?.parts) console.log(`[run] Gate A parts: ${JSON.stringify(gateA.gateA.parts)}`);
const selectedModel = gateA?.models?.selected ?? '';
if (selectedModel) process.env.LIVE_MODEL = selectedModel;

// ---- Gate B
if (gateA?.gateA?.pass && selectedModel) {
  console.log(`\n[run] Gate B — real agent E2E with ${selectedModel}`);
  const gateBExit = await run('npx', ['playwright', 'test', '--config', 'scripts/live-qa/playwright.live.config.mjs'], {
    env: {
      LIVE_LLM: '1',
      LIVE_MODEL: selectedModel,
      LIVE_PROVIDER_BASE: PROVIDER_BASE,
      LIVE_PROXY_STATS: `${PROXY_URL}/__stats`,
      LIVE_OUT: OUT,
      LIVE_SITE_URL: `http://127.0.0.1:4173/PKPilot0025/`,
    },
  });
  phases.gateB = gateBExit.code === 0 ? 'PASS' : `exit ${gateBExit.code}`;
} else {
  console.log('\n[run] Gate B skipped: Gate A did not select a tool-capable model');
  phases.gateB = 'NOT RUN';
}

// ---- Gate C
if (gateA?.gateA?.pass && selectedModel) {
  console.log('\n[run] Gate C — intelligence benchmark (30 tasks)');
  const gateCExit = await run('node', ['scripts/live-qa/benchmark.mjs'], {
    env: {
      LIVE_MODEL: selectedModel,
      LIVE_PROVIDER_BASE: PROVIDER_BASE,
      LIVE_PROXY_URL: PROXY_URL,
      LIVE_OUT: OUT,
    },
  });
  phases.gateC = gateCExit.code === 0 ? 'PASS' : `exit ${gateCExit.code}`;
} else {
  phases.gateC = 'NOT RUN';
}

// ---- stop the proxy and keep its (keyless) request log
proxy.kill('SIGTERM');
await Promise.race([proxyExited, new Promise((resolve) => setTimeout(resolve, 4000))]);
await writeFile(proxyLog, Buffer.concat(logChunks).toString('utf8').replaceAll(KEY, '[redacted]'));

// ---- charts
if (existsSync(join(OUT, 'gate-c.json'))) {
  console.log('\n[run] rendering QA charts');
  await run('node', ['scripts/live-qa/charts.mjs'], { env: { LIVE_OUT: OUT } });
  phases.charts = 'ok';
} else {
  phases.charts = 'skipped (no gate-c.json)';
}

// ---- credential leak scan, then the report (the report quotes the scan), then
// a second scan so the report itself and the charts are covered too.
console.log('\n[run] scanning evidence for credential leaks');
const scanFirst = await run('node', ['scripts/live-qa/secret-scan.mjs'], { env: { LIVE_OUT: OUT } });

// ---- report
console.log('\n[run] writing the report');
const reportExit = await run('node', ['scripts/live-qa/report.mjs'], { env: { LIVE_OUT: OUT } });
phases.report = reportExit.code === 0 ? 'ok' : `exit ${reportExit.code}`;

console.log('\n[run] re-scanning after the report and charts');
const scanExit = await run('node', ['scripts/live-qa/secret-scan.mjs'], { env: { LIVE_OUT: OUT } });
phases.secretScan = scanFirst.code === 0 && scanExit.code === 0 ? 'PASS' : 'FAIL';

console.log('\n=== LIVE QA PHASES ===');
console.log(JSON.stringify(phases, null, 2));

// Harness health: a QA finding is data, a missing credential or a leaked secret is not.
const harnessOk = phases.gateA !== 'NOT RUN' && phases.secretScan === 'PASS';
process.exit(harnessOk ? 0 : 1);
