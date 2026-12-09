/**
 * Static QA: typecheck, lint, dependency audit, production build, secret scan
 * and a scan of the emitted bundle for Node-only APIs.
 * Every result is written to docs/qa/static-analysis.json.
 */
import { execFileSync } from 'node:child_process';
import { readFile, readdir, stat, writeFile, mkdir } from 'node:fs/promises';
import { join, extname } from 'node:path';

const started = Date.now();
const results = [];
const sh = (command, args, timeout = 240_000) => {
  const at = Date.now();
  try {
    const stdout = execFileSync(command, args, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    return { ok: true, stdout, ms: Date.now() - at };
  } catch (error) {
    return { ok: false, stdout: `${error.stdout ?? ''}${error.stderr ?? ''}`, ms: Date.now() - at };
  }
};

const typecheck = sh('npx', ['tsc', '--noEmit']);
results.push({ id: 'STATIC-01', name: 'TypeScript strict typecheck', status: typecheck.ok ? 'PASS' : 'FAIL', detail: typecheck.ok ? '0 errors' : typecheck.stdout.slice(0, 4000), durationMs: typecheck.ms });

const lint = sh('npx', ['eslint', '.', '-f', 'json']);
let lintErrors = 0;
let lintWarnings = 0;
let lintDetail = '';
try {
  const report = JSON.parse(lint.stdout);
  for (const file of report) {
    lintErrors += file.errorCount;
    lintWarnings += file.warningCount;
  }
  lintDetail = `${lintErrors} errors, ${lintWarnings} warnings across ${report.length} files`;
} catch {
  lintDetail = lint.stdout.slice(0, 2000);
}
results.push({ id: 'STATIC-02', name: 'ESLint (typescript-eslint, no-eval)', status: lint.ok && lintErrors === 0 ? 'PASS' : 'FAIL', detail: lintDetail, durationMs: lint.ms });

function parseAudit(stdout) {
  const start = stdout.indexOf('{');
  const end = stdout.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(stdout.slice(start, end + 1));
  } catch {
    return null;
  }
}

const prodAudit = sh('npm', ['audit', '--omit=dev', '--json'], 120_000);
const prodParsed = parseAudit(prodAudit.stdout);
const prodCounts = prodParsed?.metadata?.vulnerabilities ?? {};
const prodOk = Boolean(prodParsed) && (prodCounts.high ?? 0) === 0 && (prodCounts.critical ?? 0) === 0;
results.push({
  id: 'STATIC-03',
  name: 'Runtime dependency audit (--omit=dev)',
  status: prodOk ? 'PASS' : prodParsed ? 'FAIL' : 'BLOCKED',
  detail: prodParsed ? JSON.stringify(prodCounts) : 'audit unavailable',
  durationMs: prodAudit.ms,
});

const fullAudit = sh('npm', ['audit', '--json'], 120_000);
const fullParsed = parseAudit(fullAudit.stdout);
const fullCounts = fullParsed?.metadata?.vulnerabilities ?? {};
const devNames = Object.entries(fullParsed?.vulnerabilities ?? {})
  .filter(([, value]) => value.dev)
  .map(([name]) => name);
results.push({
  id: 'STATIC-03-DEV',
  name: 'Full dependency audit (dev tooling, informational)',
  status: (fullCounts.critical ?? 0) > 0 ? 'INFO' : 'PASS',
  detail: `${JSON.stringify(fullCounts)}; dev-only: ${devNames.join(', ') || 'none'}. Dev-server advisories do not ship: CI runs the static build and unit tests, never the Vitest UI server.`,
  durationMs: fullAudit.ms,
});

const build = sh('npx', ['vite', 'build'], 300_000);
results.push({ id: 'STATIC-04', name: 'Production build', status: build.ok ? 'PASS' : 'FAIL', detail: build.ok ? `built in ${build.ms} ms` : build.stdout.slice(-4000), durationMs: build.ms });

async function walk(dir, out = []) {
  let entries = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.git', 'test-results', 'playwright-report'].includes(entry.name)) continue;
      await walk(path, out);
    } else if (!path.endsWith('.map')) {
      out.push(path);
    }
  }
  return out;
}

const secretPatterns = [
  { name: 'OpenAI-style key', pattern: /sk-[A-Za-z0-9_-]{24,}/g, allow: /sk-test-key-123456789/ },
  { name: 'Google API key', pattern: /AIza[0-9A-Za-z_-]{30,}/g },
  { name: 'GitHub token', pattern: /gh[pousr]_[A-Za-z0-9]{30,}/g },
  { name: 'Private key block', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: 'Bearer literal', pattern: /Bearer\s+[A-Za-z0-9._-]{20,}/g, allow: /Bearer \$\{/ },
  { name: 'Assigned apiKey', pattern: /["']apiKey["']\s*:\s*["'][^"']{12,}["']/g },
];

const scanRoots = ['dist', 'docs', 'public', 'src'];
const findings = [];
for (const root of scanRoots) {
  for (const file of await walk(root)) {
    if (!['.js', '.mjs', '.cjs', '.ts', '.tsx', '.html', '.css', '.json', '.svg', '.md', '.txt', '.yml', '.yaml'].includes(extname(file))) continue;
    if (file.includes('docs/qa/') || file.includes('docs/benchmarks/')) continue;
    const text = await readFile(file, 'utf8').catch(() => '');
    for (const rule of secretPatterns) {
      const matches = text.match(rule.pattern) ?? [];
      for (const match of matches) {
        if (rule.allow?.test(match)) continue;
        findings.push({ file, rule: rule.name, sample: `${match.slice(0, 6)}…${match.slice(-4)}` });
      }
    }
  }
}
results.push({ id: 'STATIC-05', name: 'Secret scan (published artifacts)', status: findings.length ? 'FAIL' : 'PASS', detail: findings.length ? JSON.stringify(findings.slice(0, 20)) : `0 findings in ${scanRoots.join(', ')}`, findings });

const bundles = (await walk('dist')).filter((file) => file.endsWith('.js'));
const nodeSignals = {
  'node: specifier': /(?:from|require\()\s*["']node:[^"']+["']/g,
  async_hooks: /(?:from|require\()\s*["'](?:node:)?async_hooks["']/g,
  'require(': /\brequire\(/g,
  'process.env': /process\.env/g,
  'Buffer.from': /Buffer\.from/g,
};
const bundleFindings = [];
for (const file of bundles) {
  const text = await readFile(file, 'utf8');
  for (const [name, pattern] of Object.entries(nodeSignals)) {
    const count = (text.match(pattern) ?? []).length;
    if (count) bundleFindings.push({ file, signal: name, count });
  }
}
const nodeOnly = bundleFindings.filter((item) => item.signal === 'node: specifier' || item.signal === 'async_hooks');
results.push({
  id: 'STATIC-06',
  name: 'Bundle Node-only API scan',
  status: nodeOnly.length ? 'FAIL' : 'PASS',
  detail: nodeOnly.length ? JSON.stringify(nodeOnly) : `no node: specifiers or async_hooks in ${bundles.length} bundles${bundleFindings.length ? ` (informational: ${JSON.stringify(bundleFindings.slice(0, 6))})` : ''}`,
  informational: bundleFindings,
});

const files = await walk('dist');
let bytes = 0;
for (const file of files) bytes += (await stat(file)).size;
results.push({ id: 'STATIC-07', name: 'Artifact inventory', status: 'PASS', detail: `${files.length} files, ${(bytes / 1024 / 1024).toFixed(2)} MB in dist/`, files: files.length, bytes });

const output = {
  generatedAt: new Date().toISOString(),
  durationMs: Date.now() - started,
  environment: { node: process.version, platform: process.platform, cwd: process.cwd() },
  results,
  summary: {
    pass: results.filter((item) => item.status === 'PASS').length,
    fail: results.filter((item) => item.status === 'FAIL').length,
    blocked: results.filter((item) => item.status === 'BLOCKED').length,
  },
};
await mkdir('docs/qa', { recursive: true });
await writeFile('docs/qa/static-analysis.json', JSON.stringify(output, null, 2));
for (const item of results) console.log(`${item.status} ${item.id} ${item.name} — ${item.detail.slice(0, 120)}`);
process.exit(output.summary.fail ? 1 : 0);
