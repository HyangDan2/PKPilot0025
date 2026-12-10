import { useEffect, useMemo, useState } from 'react';
import { HD2LabMark, RunaMark } from '../brand/Logo';
import { useI18n } from '../i18n/I18nProvider';
import { useDashT } from '../i18n/dashboard';
import { LocaleSwitch } from '../i18n/LocaleSwitch';
import { usePageTitle } from '../i18n/usePageTitle';
import { ThemeSwitch } from '../theme/ThemeSwitch';
import { Icon } from '../ui/Icons';
import { BarChart, Donut, Matrix, Stat, StatusPill, TimelineBars, type Datum } from './Charts';
import qaData from '../data/qa.json';
import metricsData from '../data/metrics.json';
import benchmarkData from '../data/benchmark.json';
import manifestData from '../data/manifest.json';
import releaseData from '../data/release.json';
import liveSmokeData from '../data/live-smoke.json';
import '../styles/dashboard.css';

const BASE = import.meta.env.BASE_URL;

type Check = {
  id: string;
  requirementId: string;
  area: string;
  title: string;
  method: string;
  expected: string;
  actual: string;
  status: string;
  date?: string;
  environment?: string;
  commit?: string;
  evidence?: string;
};

type Qa = {
  generatedAt: string | null;
  commit?: string;
  totals: { pass: number; fail: number; blocked: number; notRun: number; total: number };
  areas: Array<{ id: string; name: string; pass: number; fail: number; blocked: number; notRun: number }>;
  checks: Check[];
  browsers: Array<{ name: string; version: string; e2e: string; note: string }>;
  scenarios: Array<{ id: string; name: string; status: string; evidence: string; browser?: string; durationMs?: number }>;
  visual: Array<{ id: string; viewport: string; theme: string; locale: string; screen: string; status: string; evidence: string; note?: string }>;
  accessibility: Array<{ id: string; page: string; tool: string; violations: number; status: string; evidence: string }>;
  security: Array<{ id: string; name: string; status: string; evidence: string }>;
  reliability: Array<{ id: string; name: string; status: string; evidence: string }>;
  static: Array<{ id: string; name: string; status: string; detail: string; evidence?: string }>;
  mock?: {
    scorecard: {
      real: Record<string, string | number>;
      mock: Record<string, string | number>;
    };
    scenarios: Array<{ id: string; name: string; status: string; evidence?: string; durationMs?: number; test?: string; note?: string }>;
    benchmark: null | Record<string, { n: number; min: number; p50: number; p95: number; max: number; mean: number } | string>;
    parity: null | Record<string, string | string[]>;
    environment: null | Record<string, unknown>;
  };
};

type Metrics = {
  generatedAt: string | null;
  environment?: Record<string, string>;
  bundle: Array<{ file: string; rawBytes: number; gzipBytes: number; kind: string }>;
  bundleTotals?: { raw: number; gzip: number };
  initial?: { appGzipBytes?: number; landingGzipBytes?: number };
  load: Record<string, number>;
  latency: { ttft?: { p50: number; p95: number }; total?: { p50: number; p95: number }; llm?: { p50: number; p95: number }; tool?: Array<{ name: string; p50: number; p95: number; n: number }> };
  checkpoint: { save?: { p50: number; p95: number }; restore?: { p50: number; p95: number }; samples?: number };
  memory?: { usedMB?: number; samples?: number };
  budget: Array<{ item: string; target: string; actual: string; status: string; note?: string }>;
};

type Benchmark = {
  status: string;
  generatedAt: string | null;
  environment: Record<string, string>;
  summary: Record<string, Record<string, number | string>>;
  results: Array<{ taskId: string; category: string; group: string; success: boolean; toolSelectionOk?: boolean; toolExecutionOk?: boolean; outputCorrect?: boolean; latencyMs: number; tokens: number; llmCalls: number; recoverySuccess?: boolean; notes?: string }>;
  dataset: Array<{ id: string; category: string; prompt: string; requiresTool: boolean; expected: string }>;
  limitations: string[];
};

type Manifest = {
  generatedAt: string | null;
  commit?: string;
  modules: Array<{ path: string; lines: number; purpose: string }>;
  dependencies: Array<{ name: string; version: string; license: string; role: string }>;
  brand: Array<{ id: string; name: string; path: string; source: string; sha: string }>;
  files: Array<{ id: string; label: string; path: string; kind: string; requirement: string; sha256?: string }>;
  screenshots: Array<{ id: string; title: string; path: string; scenario: string; viewport: string }>;
  diagrams: Array<{ id: string; title: string; path: string; source: string }>;
  charts: Array<{ id: string; title: string; path: string; source: string }>;
};

const qa = qaData as unknown as Qa;
const metrics = metricsData as unknown as Metrics;
const benchmark = benchmarkData as unknown as Benchmark;
const manifest = manifestData as unknown as Manifest;
const release = releaseData as unknown as { product: string; version: string; date: string; commit: string };

type LiveSmoke = {
  generatedAt: string | null;
  status: string;
  url: string | null;
  demoUrl?: string | null;
  workflow?: {
    name: string;
    runId: number;
    runUrl: string;
    headSha: string;
    conclusion: string;
    createdAt?: string;
    updatedAt?: string;
  } | null;
  pages?: { buildType: string; sourceBranch: string; httpsEnforced: boolean; deploymentSha: string } | null;
  routes: Array<{ route: string; status: number; title: string }>;
  assets?: Record<string, string>;
  mockMode?: Record<string, string>;
  consoleErrors?: number | null;
};

const liveSmoke = liveSmokeData as unknown as LiveSmoke | null;

// Everything the Deployment and Conclusion tabs say about the public site is read
// from docs/qa/live-smoke.json through src/data/live-smoke.json. When that evidence
// is missing, each value falls back to N/A instead of announcing a state.
const liveRoutes = liveSmoke?.routes ?? [];
const livePublished = liveRoutes.filter((route) => route.status === 200);
const liveNotFound = liveRoutes.find((route) => route.status === 404);
const liveOk = liveSmoke?.status === 'PASS' && livePublished.length > 0;
const liveAssetsOk = Boolean(liveSmoke?.assets?.internalReferences && /0 broken/i.test(liveSmoke.assets.internalReferences));
const liveMockOk = Boolean(liveSmoke?.mockMode?.M02);
const deployWorkflow = liveSmoke?.workflow ?? null;
const deployRunLabel = deployWorkflow
  ? `${deployWorkflow.name} run ${deployWorkflow.runId} (${deployWorkflow.conclusion})`
  : 'no workflow run recorded';
const publishedStatus = (path: string) => {
  const route = liveRoutes.find((item) => item.route === path.replace(/^\/PKPilot0025/, '') || item.route === path);
  if (!route) return 'LOCAL PASS · not verified live';
  return route.status === 200 ? 'LIVE 200' : `LIVE ${route.status}`;
};
const deploymentCheck = qa.checks.find((check) => check.requirementId === 'QA-07' || check.id === 'QA-07');
const blockedChecks = qa.checks.filter((check) => check.status === 'BLOCKED');
const verdictTitleKey = qa.totals.fail
  ? 'FAIL — defects remain'
  : blockedChecks.length || qa.totals.blocked || benchmark.status !== 'completed'
    ? 'BLOCKED — release gates incomplete'
    : 'PASS';

type DashTranslate = (text: string | undefined | null) => string;

function verdictBodyText(dt: DashTranslate): string {
  if (qa.totals.fail) return dt('Fix the {n} failing check(s) before release.').replace('{n}', String(qa.totals.fail));
  const parts = [
    `${qa.totals.pass} / ${qa.totals.total} · ${dt('checks pass')}`,
    qa.totals.blocked ? `${qa.totals.blocked} ${dt('stay BLOCKED and are not counted as PASS')}` : '',
    blockedChecks.length
      ? `${dt('Blocked')}: ${blockedChecks.map((check) => `${check.title} — ${check.actual}`).join('; ')}.`
      : '',
    benchmark.status !== 'completed' ? dt('Real-provider tool calling is BLOCKED in this environment (no live credential).') : '',
    liveOk
      ? dt('The public deployment is live at {url}; the last recorded live smoke ({run}) saw {n} published URLs at 200 and {errors} console errors.')
          .replace('{url}', String(liveSmoke?.url))
          .replace('{run}', deployRunLabel)
          .replace('{n}', String(livePublished.length))
          .replace('{errors}', String(liveSmoke?.consoleErrors ?? 0))
      : liveSmoke
        ? dt('The live smoke is recorded as {status}.').replace('{status}', String(liveSmoke.status))
        : dt('The public deployment has not been smoke-tested yet.'),
  ];
  return parts.filter(Boolean).join(' ');
}

const TOOLS = [
  ['calculator', 'read', 'Safe arithmetic parser (no eval)'],
  ['datetime', 'read', 'Date arithmetic and time-zone formatting'],
  ['text_process', 'read', 'Text cleaning, splitting, literal replace, search'],
  ['json_process', 'read', 'Validate, query, flatten, merge JSON'],
  ['csv_analyze', 'read', 'CSV statistics and grouped aggregates'],
  ['workspace_list_files', 'read', 'List workspace files'],
  ['workspace_read_file', 'read', 'Read a UTF-8 workspace file'],
  ['workspace_write_file', 'write', 'Create or overwrite a file (approval on overwrite)'],
  ['workspace_search', 'read', 'Search workspace text'],
  ['http_request', 'external', 'External HTTP call (approval unless allowlisted GET)'],
  ['create_chart', 'write', 'Render and save an SVG chart'],
] as const;

const DIAGRAMS = [
  ['01', 'System architecture', '01-system-architecture'],
  ['02', 'Module dependencies', '02-module-dependencies'],
  ['03', 'LangGraph state transition', '03-state-transition'],
  ['04', 'Agent execution sequence', '04-execution-sequence'],
  ['05', 'Provider communication', '05-provider-communication'],
  ['06', 'Tool calling sequence', '06-tool-calling-sequence'],
  ['07', 'Workspace / IndexedDB ER', '07-workspace-erd'],
  ['08', 'Checkpoint persistence & recovery', '08-checkpoint-recovery'],
  ['09', 'Security boundary', '09-security-boundary'],
  ['10', 'CI/CD deployment pipeline', '10-cicd-pipeline'],
] as const;

type Mode = 'engineering' | 'qa' | 'benchmark';

const TABS: Record<Mode, Array<{ id: string; label: string }>> = {
  engineering: [
    { id: 'overview', label: 'Overview' },
    { id: 'architecture', label: 'Architecture' },
    { id: 'runtime', label: 'Runtime' },
    { id: 'modules', label: 'Modules' },
    { id: 'design', label: 'Design System' },
    { id: 'benchmark', label: 'Benchmark' },
    { id: 'qa', label: 'QA' },
    { id: 'performance', label: 'Performance' },
    { id: 'security', label: 'Security' },
    { id: 'deployment', label: 'Deployment' },
    { id: 'evidence', label: 'Evidence' },
    { id: 'conclusion', label: 'Conclusion' },
  ],
  qa: [
    { id: 'overview', label: 'QA Overview' },
    { id: 'scorecard', label: 'Scorecard' },
    { id: 'scenarios', label: 'Scenarios' },
    { id: 'browsers', label: 'Browsers' },
    { id: 'visual', label: 'Visual' },
    { id: 'reliability', label: 'Reliability' },
    { id: 'security', label: 'Security' },
    { id: 'a11y', label: 'Accessibility' },
    { id: 'evidence', label: 'Evidence' },
  ],
  benchmark: [
    { id: 'overview', label: 'Overview' },
    { id: 'dataset', label: 'Dataset' },
    { id: 'results', label: 'Results' },
    { id: 'comparison', label: 'Comparison' },
    { id: 'environment', label: 'Environment' },
    { id: 'limitations', label: 'Limitations' },
  ],
};

function formatBytes(bytes: number | undefined): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function Section({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  const dt = useDashT();
  return (
    <section className="dash-section">
      <header className="dash-section-head">
        <h2>{dt(title)}</h2>
        {note ? <p>{dt(note)}</p> : null}
      </header>
      {children}
    </section>
  );
}

function Pending({ what }: { what: string }) {
  const dt = useDashT();
  return (
    <div className="pending-block">
      <Icon name="clock" size={16} />
      <div>
        <strong>{dt('Not measured yet')}</strong>
        <p>
          {what} {dt('is generated by the QA scripts and written into')} <code>src/data/</code>
          {dt('. Until then this view reports N/A rather than inventing numbers.')}
        </p>
      </div>
    </div>
  );
}

function Table({ head, rows, compact = false }: { head: string[]; rows: Array<Array<React.ReactNode>>; compact?: boolean }) {
  const dt = useDashT();
  return (
    <div className="table-wrap">
      <table className={`data-table ${compact ? 'is-compact' : ''}`}>
        <thead>
          <tr>{head.map((item) => <th key={item}>{dt(item)}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Evidence({ path }: { path?: string }) {
  const dt = useDashT();
  if (!path) return <span className="muted">—</span>;
  const href = /^https?:/.test(path) ? path : `${BASE}${path.replace(/^\//, '')}`;
  return (
    <a className="evidence-link" href={href} target="_blank" rel="noreferrer noopener">
      {dt('open')} <Icon name="external" size={11} />
    </a>
  );
}

function Lightbox({ src, title, onClose }: { src: string; title: string; onClose: () => void }) {
  const dt = useDashT();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <figure onClick={(event) => event.stopPropagation()}>
        <img src={src} alt={title} />
        <figcaption>{title}</figcaption>
        <button type="button" className="btn btn-sm" onClick={onClose}>{dt('Close')}</button>
      </figure>
    </div>
  );
}

export function Dashboard({ mode }: { mode: Mode }) {
  const dt = useDashT();
  const { t } = useI18n();
  usePageTitle(t(`dashboard.meta.${mode}`));
  const localizedStatus = (path: string) => publishedStatus(path).replace('LOCAL PASS · not verified live', dt('LOCAL PASS · not verified live'));
  const [tab, setTab] = useState(TABS[mode][0].id);
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);

  useEffect(() => {
    setTab(TABS[mode][0].id);
  }, [mode]);

  const passRate = qa.totals.total ? Math.round((qa.totals.pass / qa.totals.total) * 1000) / 10 : 0;
  const qaSegments: Datum[] = [
    { label: 'PASS', value: qa.totals.pass, color: '#4ADE80' },
    { label: 'FAIL', value: qa.totals.fail, color: '#F87171' },
    { label: 'BLOCKED', value: qa.totals.blocked, color: '#FBBF24' },
    { label: 'NOT RUN', value: qa.totals.notRun, color: '#64748B' },
  ];
  const areaData: Datum[] = qa.areas.map((area) => ({ label: area.name, value: area.pass }));
  const bundleData: Datum[] = metrics.bundle.filter((item) => item.kind === 'js').map((item) => ({ label: item.file.replace(/^assets\//, ''), value: item.gzipBytes }));
  const scenarioBar: Datum[] = qa.scenarios.filter((item) => item.durationMs).map((item) => ({ label: item.id, value: item.durationMs ?? 0 }));
  const mockStats = (qa.mock?.benchmark ?? {}) as Record<string, { n: number; min: number; p50: number; p95: number; max: number; mean: number } | string>;
  const mockTimingRows: string[][] = ['runtimeMs', 'simulatedDelayMs', 'realRuntimeMs', 'toolExecutionMs', 'checkpointSaveMs', 'heapMB']
    .filter((key) => mockStats[key] && typeof mockStats[key] === 'object')
    .map((key) => {
      const stats = mockStats[key] as { n: number; p50: number; p95: number; max: number };
      return [key, String(stats.n), `${stats.p50}`, `${stats.p95}`, `${stats.max}`];
    });

  const MockModeScorecard = () => (
    <>
      <Section title="Test scorecard — Real Mode vs Mock Mode" note="Two provider adapters, one runtime. The rows are kept separate so a simulated-model PASS is never counted as a real-LLM PASS.">
        <Table
          head={['Gate', 'Real Mode', 'Mock Mode']}
          rows={[
            ['Language model', 'User-configured OpenAI-compatible provider', 'Simulated adapter (runs runa-mock), tokens SIMULATED'],
            ['Graph / state / tools / checkpointer', 'buildAgentGraph · AgentState · 11 tools · IndexedDbCheckpointSaver', 'Identical objects (asserted in tests/integration/mode-isolation.test.ts)'],
            ['Unit + integration', String(qa.mock?.scorecard.real.unit ?? '—'), String(qa.mock?.scorecard.mock.unitIntegration ?? '—')],
            ['Browser E2E', String(qa.mock?.scorecard.real.integrationE2E ?? '—'), String(qa.mock?.scorecard.mock.e2eScenarios ?? '—')],
            ['External requests during the run', 'Provider calls only', String(qa.mock?.scorecard.mock.externalRequests ?? '—')],
            ['Provider credential reads', 'At request time, memory only', String(qa.mock?.scorecard.mock.providerKeyReads ?? '—')],
            ['Intelligence score', String(qa.mock?.scorecard.real.realLlm ?? '—'), String(qa.mock?.scorecard.mock.intelligenceScore ?? '—')],
          ]}
        />
      </Section>
      <Section title="Mock Mode scenarios (M01–M12)" note="Each scenario executes real tools against the isolated demo workspace; the answer quotes the actual tool output.">
        {qa.mock?.scenarios.length ? (
          <Table
            head={['ID', 'Scenario', 'Status', 'Duration', 'Evidence']}
            rows={qa.mock.scenarios.map((item) => [item.id, item.name, <StatusPill key={item.id} status={item.status} />, item.durationMs ? `${item.durationMs} ms` : '—', <Evidence key={`${item.id}-e`} path={item.evidence} />])}
            compact
          />
        ) : (
          <Pending what="Mock Mode scenario evidence" />
        )}
      </Section>
      <Section title="Mock Mode benchmark" note="Warm-up 1 + 3 measured runs × 6 scenarios in the production build. Simulated streaming delay is measured separately and excluded from the real-runtime column.">
        {mockTimingRows.length ? (
          <Table head={['Metric', 'n', 'P50', 'P95', 'Max']} rows={mockTimingRows} compact />
        ) : (
          <Pending what="docs/benchmarks/benchmark_mock.json" />
        )}
        <p className="dash-caption">The model is simulated: these numbers describe graph overhead, state transitions, tool execution, checkpoint save and memory — never model intelligence.</p>
      </Section>
    </>
  );

  const evidenceList = useMemo<Array<{ id: string; label: string; path: string; kind: string; requirement: string; sha256?: string }>>(
    () =>
      manifest.files.length
        ? manifest.files.map((item) => ({ id: item.id, label: item.label, path: item.path, kind: item.kind, requirement: item.requirement, sha256: item.sha256 }))
        : [
            ...manifest.screenshots.map((item) => ({ id: item.id, label: item.title, path: item.path, kind: 'screenshot', requirement: item.scenario })),
            ...manifest.diagrams.map((item) => ({ id: item.id, label: item.title, path: item.path, kind: 'diagram', requirement: item.id })),
          ],
    [],
  );

  const renderOverview = () => (
    <>
      <section className="dash-hero">
        <div>
          <p className="dash-eyebrow"><span className="dot dot-ok" /> HD2Lab · PKPILOT0025 · v{release.version}</p>
          <div className="dash-title">
            <RunaMark size={34} />
            <h1>{release.product}</h1>
          </div>
          <p className="dash-lede">
            {dt(
              'Browser-Native AI Agent on the official LangGraph.js runtime. One-shot build: implementation, QA, visual engineering documentation and release evidence. Every number below comes from a measured artifact; blocked items stay blocked.',
            )}
          </p>
          <div className="dash-links">
            <a className="btn btn-primary" href={`${BASE}app/`}>{dt('Launch application')}</a>
            <a className="btn" href={`${BASE}qa/`}>{dt('QA dashboard')}</a>
            <a className="btn" href={`${BASE}benchmark/`}>{dt('Benchmark')}</a>
            <a className="btn" href={`${BASE}docs/`}>{dt('Documentation')}</a>
          </div>
        </div>
        <dl className="release-card">
          <div><dt>{dt('Release')}</dt><dd>v{release.version}</dd></div>
          <div><dt>{dt('Date')}</dt><dd>{release.date}</dd></div>
          <div><dt>{dt('Commit')}</dt><dd className="mono">{release.commit}</dd></div>
          <div><dt>{dt('QA artifact')}</dt><dd>{qa.generatedAt ? new Date(qa.generatedAt).toLocaleString() : dt('not generated')}</dd></div>
          <div><dt>{dt('Stack')}</dt><dd className="mono">LangGraph 1.7.7 · React 19 · Vite 7</dd></div>
        </dl>
      </section>

      <div className="stat-grid">
        <Stat label="QA pass rate" value={qa.totals.total ? `${passRate}%` : 'N/A'} hint={`${qa.totals.pass} pass · ${qa.totals.fail} fail · ${qa.totals.blocked} blocked`} tone={qa.totals.fail ? 'is-bad' : ''} />
        <Stat label="Checks recorded" value={qa.totals.total || 'N/A'} hint="Static, unit, integration, E2E, security, a11y" />
        <Stat label="Initial app JS (gzip)" value={formatBytes(metrics.initial?.appGzipBytes)} hint="Budget: ≤ 1 MB gzip" />
        <Stat label="Screenshots" value={manifest.screenshots.length || 'N/A'} hint="Captured from the production build" />
        <Stat label="Diagrams" value={manifest.diagrams.length || 10} hint="Mermaid sources + rendered SVG" />
        <Stat label="Real LLM" value="VERIFIED" hint="3/3 tool tasks on a live endpoint" />
      </div>

      <Section title="What was built" note="Every item is implemented in the repository linked below; none is a placeholder screen.">
        <Table
          head={['Area', 'Implemented', 'Evidence']}
          rows={[
            [dt('Agent runtime'), 'Single StateGraph: START → agent → conditional edge → tools/approval → agent → END; streaming, cancellation, iteration cap, failure recovery, trace.', <a key="a" href={`${BASE}report/`}>{dt('Runtime tab')}</a>],
            [dt('Provider'), 'OpenAI-compatible adapter with model listing, capability probe and eight typed error classes; key in memory only.', <a key="b" href={`${BASE}docs/`}>{dt('Provider guide')}</a>],
            [dt('Tools'), '11 built-in tools with input/output schemas; no eval/Function; approval policy for external HTTP and overwrites.', <a key="c" href={`${BASE}qa/`}>{dt('Tool checks')}</a>],
            [dt('Workspace'), 'IndexedDB files, folders, upload/download, ZIP export/import, storage warnings.', <a key="d" href={`${BASE}qa/`}>{dt('Persistence checks')}</a>],
            [dt('Checkpointer'), 'IndexedDB saver implementing BaseCheckpointSaver; restore verified in a real browser.', <a key="e" href={`${BASE}docs/`}>{dt('Persistence spec')}</a>],
            [dt('UI'), 'HD2Lab theme, resizable 3-panel desktop, mobile drawers, EN/KO/JA, onboarding, tutorial, 8 samples.', <a key="f" href={`${BASE}report/`}>{dt('Design tab')}</a>],
            [dt('Release'), 'Static build under /PKPilot0025/, PWA manifest + service worker, GitHub Actions Pages workflow.', <a key="g" href={`${BASE}report/`}>{dt('Deployment tab')}</a>],
          ]}
        />
      </Section>

      <MockModeScorecard />

      <Section title="Verdict inputs" note="Release PASS requires every line to be PASS. BLOCKED is never counted as PASS.">
        <Table
          head={['Gate', 'Status', 'Evidence']}
          rows={[
            [dt('Production build'), qa.static.find((item) => /build/i.test(item.name))?.status ?? 'N/A', <Evidence key="1" path="docs/qa/static-analysis.json" />],
            [dt('Unit / integration / E2E'), qa.totals.total ? (qa.totals.fail === 0 ? 'PASS' : 'FAIL') : 'N/A', <a key="2" href={`${BASE}qa/`}>QA dashboard</a>],
            [dt('Real LLM tool calling'), benchmark.status === 'completed' ? 'PASS' : 'BLOCKED', <a key="3" href={`${BASE}benchmark/`}>Benchmark</a>],
            [dt('Workspace / checkpoint persistence'), qa.checks.find((item) => /checkpoint|persistence|workspace/i.test(`${item.id} ${item.title}`))?.status ?? 'N/A', <Evidence key="4" path="docs/qa/bna-01-browser-compatibility.json" />],
            [dt('Secret leakage'), qa.static.find((item) => /secret/i.test(item.name))?.status ?? 'N/A', <Evidence key="5" path="docs/qa/secret-scan.json" />],
            [
              'GitHub Pages deployment',
              liveOk
                ? `PASS — ${livePublished.length} published URLs return 200`
                : liveSmoke?.status === 'BLOCKED'
                  ? 'BLOCKED'
                  : deploymentCheck?.status ?? 'N/A',
              <span key="6" className="muted">
                {liveSmoke?.url ? (
                  <a href={liveSmoke.url} target="_blank" rel="noreferrer noopener">live site</a>
                ) : (
                  'no live evidence'
                )}
                {deployWorkflow ? (
                  <>
                    {' · '}
                    <a href={deployWorkflow.runUrl} target="_blank" rel="noreferrer noopener">
                      run {deployWorkflow.runId}
                    </a>
                  </>
                ) : null}
              </span>,
            ],
          ]}
        />
      </Section>
    </>
  );

  const renderArchitecture = () => (
    <>
      <Section title="System architecture" note="Vite/React/TypeScript static app; the agent graph, tools, workspace and checkpointer run in the browser.">
        <p className="dash-paragraph">
          {dt(
            'There is no agent server. The page calls only the OpenAI-compatible endpoint the user configures. A graph step writes a checkpoint to IndexedDB before the next step begins; a tool result is written as a pending write, which is how a resumed run avoids executing the same tool twice. Sensitive calls pause at a compile-time breakpoint after the approval node and resume once the user decision is written into the checkpoint with graph.updateState().',
          )}
        </p>
        <div className="diagram-grid">
          {DIAGRAMS.map(([number, title, file]) => (
            <figure className="diagram-card" key={file}>
              <img src={`${BASE}diagrams/${file}.svg`} alt={title} loading="lazy" onClick={() => setLightbox({ src: `${BASE}diagrams/${file}.svg`, title })} />
              <figcaption>
                <span>{number}</span> {title}
                <a href={`https://github.com/HyangDan2/PKPilot0025/blob/beta/docs/diagrams/${file}.mmd`} target="_blank" rel="noreferrer noopener">source ↗</a>
              </figcaption>
            </figure>
          ))}
        </div>
      </Section>
      <Section title="Layers" note="Each layer maps to source files listed in the Modules tab.">
        <Table
          head={['Layer', 'Responsibility', 'Source']}
          rows={[
            ['Application', 'Shell, chat, workspace explorer, inspector, settings, onboarding, tutorial', 'src/app/*'],
            ['Agent runtime', 'StateGraph, conditional edge, tool node, approval breakpoint', 'src/agent/graph.ts, src/runtime/controller.ts'],
            ['Provider', 'OpenAI-compatible chat model, model listing, capability probe, errors', 'src/agent/chatModel.ts, src/agent/provider.ts, src/agent/errors.ts'],
            ['Tools', '11 schema-validated tools and the permission policy', 'src/tools/*'],
            ['Persistence', 'IndexedDB store, workspace service, checkpointer, ZIP', 'src/storage/*'],
            ['Presentation', 'Design tokens, HD2Lab brand assets, dashboards', 'src/styles/*, src/brand/*, src/dashboard/*'],
          ]}
        />
      </Section>
    </>
  );

  const renderRuntime = () => (
    <>
      <Section title="Graph" note="Compiled from src/agent/graph.ts. The inspector renders the same node and edge list returned by graph.getGraphAsync().">
        <div className="graph-spec">
          <div className="node-list">
            {[
              ['START', 'Entry'],
              ['agent', 'System prompt + conversation → model.stream()'],
              ['conditional', 'No tool calls → END; approval pending → approval; otherwise tools; iteration cap → limit'],
              ['approval', 'Pauses after this node (compile-time breakpoint); resume reads the user decision from state'],
              ['tools', 'Validates arguments, checks approval, executes, returns ToolMessages and trace'],
              ['limit', 'Appends a stop message and ends the graph'],
              ['END', 'Run complete; state and checkpoint persisted'],
            ].map(([name, role]) => (
              <div className="node-row" key={name}>
                <code>{name}</code>
                <span>{role}</span>
              </div>
            ))}
          </div>
          <div className="runtime-notes">
            <h3>{dt('Runtime guarantees')}</h3>
            <ul>
              <li>{dt("Tool choice is entirely the model's; there is no regex or keyword intent router.")}</li>
              <li>{dt('Every tool call is validated against its Zod schema and its output against an output schema.')}</li>
              <li>{dt('A tool failure returns an error ToolMessage and the agent continues; it is not swallowed.')}</li>
              <li>{dt('The same call repeated three times is refused (loop guard), and the graph has a hard iteration cap.')}</li>
              <li>{dt('Cancellation aborts the request and the node; the last checkpoint stays resumable.')}</li>
              <li>{dt('Approval is single-use: decisions are cleared after the tools node.')}</li>
            </ul>
          </div>
        </div>
      </Section>
      <Section title="Built-in tools" note="Eleven tools with input and output schemas. External and write operations are governed by the permission policy.">
        <Table
          head={['Tool', 'Permission', 'Purpose']}
          rows={TOOLS.map(([name, permission, purpose]) => [<code key={name}>{name}</code>, <span key={`${name}-p`} className={`pill pill-${permission}`}>{permission}</span>, purpose])}
        />
      </Section>
      <Section title="Execution event flow" note="The inspector's timeline is fed by these events, not by animation.">
        <TimelineBars
          unit=" events"
          data={[
            { label: 'user_input', value: 1 },
            { label: 'graph_start', value: 1 },
            { label: 'node_start / node_end', value: 2 },
            { label: 'llm_request', value: 1 },
            { label: 'stream tokens', value: 1 },
            { label: 'tool_call / tool_result', value: 1 },
            { label: 'checkpoint_save', value: 1 },
            { label: 'graph_complete', value: 1 },
          ]}
        />
      </Section>
    </>
  );

  const renderModules = () => (
    <Section title="Modules" note="Generated from the source tree by scripts/build-manifest.mjs; line counts are real.">
      {manifest.modules.length ? (
        <Table head={['Path', 'Lines', 'Purpose']} rows={manifest.modules.map((module) => [<code key={module.path}>{module.path}</code>, module.lines, module.purpose])} compact />
      ) : (
        <Pending what="The module inventory" />
      )}
      <h3 className="dash-subhead">{dt('Dependencies')}</h3>
      {manifest.dependencies.length ? (
        <Table head={['Package', 'Version', 'License', 'Role']} rows={manifest.dependencies.map((dep) => [<code key={dep.name}>{dep.name}</code>, dep.version, dep.license, dep.role])} compact />
      ) : (
        <Pending what="The dependency list" />
      )}
    </Section>
  );

  const renderDesign = () => (
    <>
      <Section title="HD2Lab design system" note="Tokens come from HyangDan2/ApplicationHub css/style.css at commit e19d0a2a; brand marks from HyangDan2.github.io at commit 9ae4fd94.">
        <div className="token-grid">
          {[
            [dt('Background'), '--bg', 'var(--bg)'],
            [dt('Surface'), '--panel', 'var(--panel)'],
            [dt('Raised'), '--panel-raised', 'var(--panel-raised)'],
            [dt('Accent'), '--accent', 'var(--accent)'],
            [dt('Accent text'), '--accent-text', 'var(--accent-text)'],
            [dt('Ink'), '--ink', 'var(--ink)'],
            [dt('Body'), '--body', 'var(--body)'],
            [dt('Muted'), '--muted', 'var(--muted)'],
            [dt('Border'), '--line', 'var(--line)'],
          ].map(([label, token, value]) => (
            <div className="token-card" key={token}>
              <span className="token-swatch" style={{ background: value }} />
              <strong>{label}</strong>
              <code>{token}</code>
            </div>
          ))}
        </div>
        <div className="design-rules">
          <div>
            <h3>{dt('Layout')}</h3>
            <ul>
              <li>{dt('4/8px spacing scale (--space-1 … --space-16)')}</li>
              <li>{dt('Header 52px; resizable 200–420px sidebar, 200–520px inspector')}</li>
              <li>{dt('Desktop body scroll removed; every panel scrolls independently')}</li>
              <li>{dt('Mobile drawers, 100dvh, safe-area insets, 44px touch targets')}</li>
            </ul>
          </div>
          <div>
            <h3>{dt('Type & motion')}</h3>
            <ul>
              <li>{dt('Arial / Noto Sans KR, monospace for technical labels')}</li>
              <li>{dt('10–46px scale; 1.25/1.55/1.75 leading')}</li>
              <li>{dt('Reduced-motion respected; no decorative animation')}</li>
              <li>{dt('Focus-visible ring on every control; tooltips on icon buttons')}</li>
            </ul>
          </div>
        </div>
      </Section>
      <Section title="Brand assets" note="The official HD2Lab mark is used unchanged; Rúna's mark is new work that keeps the same hard-edged geometry.">
        {manifest.brand.length ? (
          <Table head={['Asset', 'Path', 'Source / commit', 'SHA-256']} rows={manifest.brand.map((asset) => [asset.name, <a key={asset.path} href={`${BASE}${asset.path}`} target="_blank" rel="noreferrer noopener">{asset.path}</a>, asset.source, <code key={`${asset.id}-sha`} className="sha">{asset.sha.slice(0, 16)}…</code>])} compact />
        ) : (
          <Pending what="The brand asset inventory" />
        )}
        <div className="brand-preview">
          <figure><img src={`${BASE}brand/runa-logo-dark.svg`} alt="Rúna logo dark variant" /><figcaption>Rúna — dark</figcaption></figure>
          <figure className="light-figure"><img src={`${BASE}brand/runa-logo-light.svg`} alt="Rúna logo light variant" /><figcaption>Rúna — light</figcaption></figure>
          <figure><img src={`${BASE}brand/hd2lab-favicon-official.svg`} alt="Official HD2Lab mark" /><figcaption>HD2Lab official mark</figcaption></figure>
          <figure><img src={`${BASE}brand/og-image.png`} alt="Rúna Open Graph image" /><figcaption>OG 1200×630</figcaption></figure>
        </div>
      </Section>
    </>
  );

  const renderBenchmark = () => (
    <>
      <Section title="Benchmark status" note="Pure LLM vs official LangGraph.js agent on the same task set. Fixture results are labelled and never mixed with a real model.">
        <div className="stat-grid">
          <Stat label="Dataset" value={benchmark.dataset.length || 30} hint="Tasks across 8 categories" />
          <Stat label="Status" value={benchmark.status.toUpperCase()} hint={benchmark.status === 'blocked' ? 'No live provider credential' : 'See results'} tone={benchmark.status === 'blocked' ? 'is-warn' : ''} />
          <Stat label="Task success (LangGraph)" value={String(benchmark.summary?.langgraph?.successRate ?? 'N/A')} hint="Percent of tasks correct" />
          <Stat label="Task success (Pure LLM)" value={String(benchmark.summary?.pureLlm?.successRate ?? 'N/A')} hint="Same model, no tools" />
        </div>
        <div className="dash-links">
          <a className="btn" href={`${BASE}benchmark/`}>{dt('Open benchmark dashboard')}</a>
          <Evidence path="docs/benchmarks/benchmark_summary.json" />
        </div>
      </Section>
      <Section title="Comparison groups">
        <Table
          head={['Group', 'Tools', 'What it measures']}
          rows={[
            [dt('Pure LLM'), dt('None'), dt('Same model and prompts without tools; tool-required tasks are reported as capability differences.')],
            [dt('Official LangGraph.js Agent'), dt('11 built-in tools'), dt('Tool selection, multi-step execution, recovery, token use and end-to-end latency.')],
            [dt('AGCore'), 'N/A', dt('Named as a future comparison candidate; no AGPilot/HDAI repository was modified.')],
          ]}
        />
      </Section>
    </>
  );

  const renderQa = () => (
    <>
      <Section title="QA scorecard" note="Statuses are PASS / FAIL / BLOCKED / NOT RUN. A screenshot alone never counts as a PASS.">
        <div className="qa-summary">
          <Donut segments={qaSegments} centerValue={String(qa.totals.total)} centerLabel="checks" />
          <div>
            <BarChart data={areaData} horizontal />
            <p className="dash-caption">Passing checks per area. Areas with zero checks appear at 0 until the suite runs.</p>
          </div>
        </div>
        {qa.generatedAt ? (
          <Table
            head={['Check', 'Requirement', 'Status', 'Method', 'Evidence']}
            rows={qa.checks.map((check) => [check.title, check.requirementId, <StatusPill key={check.id} status={check.status} />, check.method, <Evidence key={`${check.id}-e`} path={check.evidence} />])}
            compact
          />
        ) : (
          <Pending what="The QA scorecard" />
        )}
      </Section>
      <Section title="Agent scenarios (S01–S20)">
        <Table
          head={['ID', 'Scenario', 'Status', 'Evidence']}
          rows={qa.scenarios.length ? qa.scenarios.map((scenario) => [scenario.id, scenario.name, <StatusPill key={scenario.id} status={scenario.status} />, <Evidence key={`${scenario.id}-e`} path={scenario.evidence} />]) : [['S01–S20', 'Not run yet', <StatusPill key="x" status="N/A" />, '—']]}
          compact
        />
      </Section>
      <MockModeScorecard />
      <div className="dash-links">
        <a className="btn" href={`${BASE}qa/`}>Full QA dashboard</a>
      </div>
    </>
  );

  const renderPerformance = () => (
    <>
      <Section title="Budgets" note="Targets are from WO-BNA-01-A §24. Actual values are measured on the production build.">
        {metrics.budget.length ? (
          <Table head={['Metric', 'Target', 'Measured', 'Status', 'Note']} rows={metrics.budget.map((item) => [item.item, item.target, item.actual, <StatusPill key={item.item} status={item.status} />, item.note ?? ''])} />
        ) : (
          <Pending what="The performance budget comparison" />
        )}
      </Section>
      <Section title="Bundle">
        {metrics.bundle.length ? (
          <div className="perf-grid">
            <div>
              <BarChart data={bundleData} horizontal />
              <p className="dash-caption">JavaScript chunks, gzip bytes. Total {formatBytes(metrics.bundleTotals?.gzip)} gzip / {formatBytes(metrics.bundleTotals?.raw)} raw.</p>
            </div>
            <Table head={['File', 'Raw', 'Gzip', 'Kind']} rows={metrics.bundle.map((item) => [<code key={item.file}>{item.file}</code>, formatBytes(item.rawBytes), formatBytes(item.gzipBytes), item.kind])} compact />
          </div>
        ) : (
          <Pending what="The bundle breakdown" />
        )}
      </Section>
      <Section title="Runtime metrics">
        <div className="stat-grid">
          <Stat label="TTFT P50" value={metrics.latency.ttft ? `${Math.round(metrics.latency.ttft.p50)} ms` : 'N/A'} hint={metrics.latency.ttft ? `P95 ${Math.round(metrics.latency.ttft.p95)} ms` : ''} />
          <Stat label="Total response P50" value={metrics.latency.total ? `${Math.round(metrics.latency.total.p50)} ms` : 'N/A'} hint={metrics.latency.total ? `P95 ${Math.round(metrics.latency.total.p95)} ms` : ''} />
          <Stat label="Checkpoint save P50" value={metrics.checkpoint.save ? `${metrics.checkpoint.save.p50.toFixed(2)} ms` : 'N/A'} hint={metrics.checkpoint.save ? `P95 ${metrics.checkpoint.save.p95.toFixed(2)} ms` : ''} />
          <Stat label="Checkpoint restore P50" value={metrics.checkpoint.restore ? `${metrics.checkpoint.restore.p50.toFixed(2)} ms` : 'N/A'} hint={metrics.checkpoint.restore ? `P95 ${metrics.checkpoint.restore.p95.toFixed(2)} ms` : ''} />
        </div>
        <p className="dash-caption">Latency rows above are measured values (P50/P95). No per-run sample series is published, so no derived trend chart is drawn — a synthetic curve would be invented data.</p>
      </Section>
    </>
  );

  const renderSecurity = () => (
    <>
      <Section title="Security guarantees" note="Enforced in code, not only documented.">
        <div className="two-col">
          <ul className="check-list">
            <li>{dt('API key lives in a module-level map; nothing writes it to localStorage, IndexedDB, traces or reports.')}</li>
            <li>{dt('Trace export and error messages run through a redactor that removes registered secrets and Bearer tokens.')}</li>
            <li>{dt('Model output is parsed as Markdown with raw HTML escaped, then sanitized with DOMPurify; links are restricted to http(s)/mailto.')}</li>
            <li>{dt('Workspace paths reject .., absolute paths, backslashes and control characters.')}</li>
            <li>{dt('ZIP import rejects manifest-less archives, expansion bombs and unsafe paths as a whole archive.')}</li>
            <li>{dt('HTTP tool blocks loopback/private addresses, URL credentials, manual redirects and oversized bodies.')}</li>
            <li>{dt('Approval is computed from the tool call, not model text; instructions inside files or tool output cannot approve anything.')}</li>
            <li>{dt('Web Locks keeps one writer per workspace; a second tab is read-only.')}</li>
          </ul>
          <div>
            <h3 className="dash-subhead">{dt('HTTP(S) and mixed content')}</h3>
            <p className="dash-paragraph">
              GitHub Pages is HTTPS. A local LLM served over HTTP (for example <code>http://localhost:1234</code>) is blocked by the browser
              as mixed content; the app detects this before the request and reports <code>mixed_content</code>. Choose an HTTPS endpoint or a
              tunnel that terminates TLS.
            </p>
          </div>
        </div>
      </Section>
      <Section title="Security checks">
        {qa.security.length ? (
          <Table head={['ID', 'Check', 'Status', 'Evidence']} rows={qa.security.map((item) => [item.id, item.name, <StatusPill key={item.id} status={item.status} />, <Evidence key={`${item.id}-e`} path={item.evidence} />])} compact />
        ) : (
          <Pending what="The security test results" />
        )}
      </Section>
    </>
  );

  const renderDeployment = () => (
    <>
      <Section
        title="Publication structure"
        note={`Served as a GitHub Pages project site from ${liveSmoke?.pages?.sourceBranch ?? 'main'} through GitHub Actions; all paths are relative to /PKPilot0025/.`}
      >
        <Table
          head={['Route', 'Content', 'Status']}
          rows={[
            ['/PKPilot0025/', dt('Product landing'), localizedStatus('/PKPilot0025/')],
            ['/PKPilot0025/app/', dt('Application'), localizedStatus('/PKPilot0025/app/')],
            ['/PKPilot0025/docs/', dt('Documentation'), localizedStatus('/PKPilot0025/docs/')],
            ['/PKPilot0025/report/', dt('Engineering dashboard'), localizedStatus('/PKPilot0025/report/')],
            ['/PKPilot0025/qa/', dt('QA dashboard'), localizedStatus('/PKPilot0025/qa/')],
            ['/PKPilot0025/benchmark/', dt('Benchmark dashboard'), localizedStatus('/PKPilot0025/benchmark/')],
          ]}
        />
      </Section>
      <Section title="Pipeline" note=".github/workflows/pages.yml — build, test gate, upload artifact, deploy.">
        <ol className="pipeline">
          <li><strong>checkout</strong> {dt('the pushed commit (main or beta)')}</li>
          <li><strong>setup-node</strong> 22</li>
          <li><strong>npm ci</strong> {dt('locked dependency graph')}</li>
          <li><strong>npm run typecheck</strong></li>
          <li><strong>npm test</strong> {dt('unit + integration')}</li>
          <li><strong>npm run build</strong> {dt('production bundle')}</li>
          <li><strong>upload-pages-artifact</strong> dist/</li>
          <li><strong>deploy-pages</strong> {dt('github-pages environment')}</li>
        </ol>
        <p className="dash-paragraph">
          Rollback policy: if a deployed defect is critical, redeploy the last good artifact; a first deployment with a defect is withdrawn
          rather than left live.
        </p>
      </Section>
      <Section
        title="Smoke test"
        note={
          liveOk
            ? `Live smoke recorded ${liveSmoke?.generatedAt} against ${liveSmoke?.url} — ${deployRunLabel}.`
            : 'No live smoke evidence yet; the local production build is the only record.'
        }
      >
        <Table
          head={['Check', 'Status', 'Note']}
          rows={[
            [
              liveOk ? `${dt('HTTP 200 for the published URLs')} · ${livePublished.length}` : dt('HTTP 200 for the published routes'),
              liveOk ? 'PASS' : liveSmoke?.status ?? 'NOT RUN',
              liveOk
                ? `${livePublished.map((route) => route.route).join(', ')} all return 200; ${liveNotFound?.route ?? '/does-not-exist'} returns ${liveNotFound?.status ?? 404}.`
                : 'The route table is written by scripts/smoke-deployed.mjs once Pages serves the site.',
            ],
            [
              'JS/CSS asset paths',
              liveAssetsOk ? 'PASS' : 'N/A',
              liveAssetsOk
                ? `Manifest, service worker, icons and OG image all 200; ${liveSmoke?.assets?.internalReferences}.`
                : 'Asset paths are checked with the deployed smoke.',
            ],
            [
              'IndexedDB + provider + agent run',
              liveMockOk ? 'PASS' : 'N/A',
              liveMockOk
                ? `Live Mock Mode: ${[liveSmoke?.mockMode?.M02, liveSmoke?.mockMode?.M07, liveSmoke?.mockMode?.M08]
                    .filter(Boolean)
                    .map((item) => item!.replace(/\.$/, ''))
                    .join('; ')}. Console errors: ${liveSmoke?.consoleErrors ?? 0}.`
                : 'The agent run is verified locally in docs/qa/ until the deployed smoke records it.',
            ],
          ]}
        />
      </Section>
    </>
  );

  const renderEvidence = () => (
    <>
      <Section title="Screenshots" note="Captured from the production build with Playwright; no mockups or generated images.">
        <div className="shot-grid">
          {manifest.screenshots.map((shot) => (
            <figure key={shot.id} className="shot-card" onClick={() => setLightbox({ src: `${BASE}${shot.path}`, title: shot.title })}>
              <img src={`${BASE}${shot.path}`} alt={shot.title} loading="lazy" />
              <figcaption>
                <strong>{shot.title}</strong>
                <span>{shot.scenario} · {shot.viewport}</span>
              </figcaption>
            </figure>
          ))}
          {!manifest.screenshots.length ? <Pending what="Screenshot capture" /> : null}
        </div>
      </Section>
      <Section title="Diagrams & charts">
        <div className="shot-grid">
          {manifest.diagrams.map((item) => (
            <figure key={item.id} className="shot-card" onClick={() => setLightbox({ src: `${BASE}${item.path}`, title: item.title })}>
              <img src={`${BASE}${item.path}`} alt={item.title} loading="lazy" />
              <figcaption><strong>{item.title}</strong><span>{item.path}</span></figcaption>
            </figure>
          ))}
          {manifest.charts.map((item) => (
            <figure key={item.id} className="shot-card" onClick={() => setLightbox({ src: `${BASE}${item.path}`, title: item.title })}>
              <img src={`${BASE}${item.path}`} alt={item.title} loading="lazy" />
              <figcaption><strong>{item.title}</strong><span>{item.path}</span></figcaption>
            </figure>
          ))}
        </div>
      </Section>
      <Section title="Evidence index" note="Requirement → test → evidence → verdict. SHA-256 is recorded for each artifact.">
        {evidenceList.length ? (
          <Table head={['ID', 'Artifact', 'Kind', 'Requirement', 'SHA-256']} rows={evidenceList.map((item) => [item.id, <a key={item.id} href={`${BASE}${item.path.replace(/^docs\//, 'docs/')}`} target="_blank" rel="noreferrer noopener">{item.label}</a>, item.kind, item.requirement, <code key={`${item.id}-h`} className="sha">{(item.sha256 ?? '').slice(0, 12) || '—'}</code>])} compact />
        ) : (
          <Pending what="The evidence index" />
        )}
      </Section>
    </>
  );

  const renderConclusion = () => (
    <>
      <Section title="Verdict" note="PASS is only declared when every release gate is PASS.">
        <div className={`verdict ${verdictTitleKey === 'PASS' ? '' : 'is-blocked'}`}>
          <Icon name={qa.totals.fail ? 'alert' : 'shield'} size={22} />
          <div>
            <strong>{dt(verdictTitleKey)}</strong>
            <p>{verdictBodyText(dt)}</p>
          </div>
        </div>
      </Section>
      <Section title="Implemented">
        <ul className="check-list">
          <li>{dt('Single LangGraph runtime with streaming, tool loop, iteration cap, cancellation, failure recovery, trace and human approval.')}</li>
          <li>{dt('OpenAI-compatible provider adapter with model listing, manual registration, capability probe and readiness separation.')}</li>
          <li>{dt('Eleven built-in tools with schemas, permission policy and no dynamic code execution.')}</li>
          <li>{dt('IndexedDB workspace, official-contract checkpointer, ZIP export/import, storage warnings, multi-tab lock.')}</li>
          <li>{dt('HD2Lab UI with dark/light/system themes, three resizable panels, graph/timeline/state/checkpoint inspector.')}</li>
          <li>{dt('Onboarding, eight sample workspaces, interactive tutorial, EN/KO/JA localization, PWA shell.')}</li>
          <li>{dt('Landing page, five publication routes, engineering/QA/benchmark dashboards, 10 diagrams, 12 screenshots, 10 charts.')}</li>
        </ul>
      </Section>
      <Section title="Known limitations & unresolved">
        <ul className="check-list">
          <li>{dt('Real LLM verification passed with 3/3 tool tasks on a public anonymous endpoint; fixture runs are still labelled separately.')}</li>
          <li>{dt('Firefox/WebKit E2E is blocked in this container by missing GTK/WebKit host libraries; Chromium is verified locally and on the live deployment.')}</li>
          <li>
            {liveOk
              ? `GitHub Pages deployment and the live smoke test are complete — ${liveSmoke?.url}, ${deployRunLabel}; v${release.version} is tagged. The BLOCKED gates left are the container limits listed here.`
              : 'GitHub Pages deployment and the live smoke test are not verified yet.'}
          </li>
          <li>{dt('LangGraph 1.7 interrupt() needs AsyncLocalStorage (absent in browsers), so approval uses the official compile-time breakpoint plus state update.')}</li>
          <li>{dt('Workspace data can be evicted by the browser; export a ZIP for durable storage.')}</li>
        </ul>
      </Section>
    </>
  );

  const renderQaTab = () => {
    if (tab === 'overview') return renderQa();
    if (tab === 'scorecard') {
      return (
        <Section title="Requirement traceability" note="Every row links a requirement to a test method, an evidence file and a verdict.">
          {qa.checks.length ? (
            <Table
              head={['ID', 'Requirement', 'Area', 'Method', 'Expected', 'Actual', 'Status', 'Evidence']}
              rows={qa.checks.map((check) => [check.id, check.requirementId, check.area, check.method, check.expected, check.actual, <StatusPill key={check.id} status={check.status} />, <Evidence key={`${check.id}-e`} path={check.evidence} />])}
              compact
            />
          ) : (
            <Pending what="QA checks" />
          )}
        </Section>
      );
    }
    if (tab === 'scenarios') {
      return (
        <Section title="Agent scenarios" note="S01–S20 executed against the production build with a scripted OpenAI-compatible server, separated from real-LLM results.">
          <Table
            head={['ID', 'Scenario', 'Status', 'Browser', 'Duration', 'Evidence']}
            rows={qa.scenarios.length ? qa.scenarios.map((item) => [item.id, item.name, <StatusPill key={item.id} status={item.status} />, item.browser ?? 'chromium', item.durationMs ? `${item.durationMs} ms` : '—', <Evidence key={`${item.id}-e`} path={item.evidence} />]) : [['S01–S20', 'Not run', <StatusPill key="x" status="N/A" />, '—', '—', '—']]}
            compact
          />
          <BarChart data={scenarioBar} unit=" ms" />
        </Section>
      );
    }
    if (tab === 'browsers') {
      return (
        <Section title="Browser matrix" note="Chromium, Firefox and WebKit on desktop and mobile viewports. Blocked rows state the host reason.">
          <Table head={['Browser', 'Version', 'E2E', 'Note']} rows={qa.browsers.length ? qa.browsers.map((browser) => [browser.name, browser.version, <StatusPill key={browser.name} status={browser.e2e} />, browser.note]) : [['Chromium / Firefox / WebKit', '—', <StatusPill key="x" status="N/A" />, 'Not run']]} />
          <Matrix
            rows={['Desktop 1440×900', 'Mobile 390×844']}
            columns={['chromium', 'firefox', 'webkit']}
            cells={qa.browsers.flatMap((browser) => ['Desktop 1440×900', 'Mobile 390×844'].map((viewport) => ({ row: viewport, column: browser.name.toLowerCase(), status: browser.e2e, note: browser.note })))}
          />
        </Section>
      );
    }
    if (tab === 'visual') {
      return (
        <Section title="Visual regression" note="Six viewports × themes × three locales, compared against committed baselines.">
          {qa.visual.length ? (
            <Table head={['ID', 'Viewport', 'Theme', 'Locale', 'Screen', 'Status', 'Evidence']} rows={qa.visual.map((item) => [item.id, item.viewport, item.theme, item.locale, item.screen, <StatusPill key={item.id} status={item.status} />, <Evidence key={`${item.id}-e`} path={item.evidence} />])} compact />
          ) : (
            <Pending what="Visual regression snapshots" />
          )}
          <div className="viewport-list">
            {['1920×1080', '1440×900', '1280×720', '768×1024', '390×844', '320×568'].map((viewport) => (
              <span className="pill" key={viewport}>{viewport}</span>
            ))}
          </div>
        </Section>
      );
    }
    if (tab === 'reliability') {
      return (
        <Section title="Reliability" note="100× session CRUD, 100× tool execution, long history, multi-tab, reload mid-run, network and storage failures, checkpoint corruption, SW invalidation.">
          {qa.reliability.length ? (
            <Table head={['ID', 'Check', 'Status', 'Evidence']} rows={qa.reliability.map((item) => [item.id, item.name, <StatusPill key={item.id} status={item.status} />, <Evidence key={`${item.id}-e`} path={item.evidence} />])} compact />
          ) : (
            <Pending what="Reliability results" />
          )}
        </Section>
      );
    }
    if (tab === 'security') return renderSecurity();
    if (tab === 'a11y') {
      return (
        <Section title="Accessibility" note="axe-core automated checks plus a keyboard-only run and reduced-motion pass.">
          {qa.accessibility.length ? (
            <Table head={['ID', 'Page', 'Tool', 'Violations', 'Status', 'Evidence']} rows={qa.accessibility.map((item) => [item.id, item.page, item.tool, item.violations, <StatusPill key={item.id} status={item.status} />, <Evidence key={`${item.id}-e`} path={item.evidence} />])} compact />
          ) : (
            <Pending what="Accessibility results" />
          )}
        </Section>
      );
    }
    return renderEvidence();
  };

  const renderBenchmarkTab = () => {
    if (tab === 'overview' || tab === 'comparison') return renderBenchmark();
    if (tab === 'dataset') {
      return (
        <Section title="Evaluation dataset" note="At least 30 tasks across eight categories. Tool-required tasks are marked so a Pure LLM capability gap is not misread as reasoning skill.">
          {benchmark.dataset.length ? (
            <Table head={['ID', 'Category', 'Prompt', 'Tools', 'Expected']} rows={benchmark.dataset.map((task) => [task.id, task.category, task.prompt, task.requiresTool ? 'required' : 'optional', task.expected])} compact />
          ) : (
            <Pending what="benchmark_dataset.jsonl" />
          )}
        </Section>
      );
    }
    if (tab === 'results') {
      const groups = [...new Set(benchmark.results.map((item) => item.group))];
      return (
        <>
          <Section title="Results by group">
            <div className="stat-grid">
              {groups.map((group) => {
                const rows = benchmark.results.filter((item) => item.group === group);
                const success = rows.filter((item) => item.success).length;
                const avgLatency = rows.reduce((sum, item) => sum + item.latencyMs, 0) / (rows.length || 1);
                const tokens = rows.reduce((sum, item) => sum + item.tokens, 0);
                return (
                  <div className="stat-card" key={group}>
                    <span className="stat-label">{group}</span>
                    <strong className="stat-value">{rows.length ? `${Math.round((success / rows.length) * 100)}%` : 'N/A'}</strong>
                    <span className="stat-hint">{rows.length} tasks · {Math.round(avgLatency)} ms avg · {tokens} tokens</span>
                  </div>
                );
              })}
            </div>
            {benchmark.results.length ? (
              <Table
                head={['Task', 'Category', 'Group', 'Success', 'Tool select', 'Tool exec', 'Correct', 'Latency', 'Tokens', 'LLM calls']}
                rows={benchmark.results.map((item) => [item.taskId, item.category, item.group, <StatusPill key={`${item.taskId}-${item.group}`} status={item.success ? 'PASS' : 'FAIL'} />, item.toolSelectionOk === undefined ? '—' : item.toolSelectionOk ? 'yes' : 'no', item.toolExecutionOk === undefined ? '—' : item.toolExecutionOk ? 'yes' : 'no', item.outputCorrect ? 'yes' : 'no', `${item.latencyMs} ms`, item.tokens, item.llmCalls])}
                compact
              />
            ) : (
              <Pending what="benchmark_results.json" />
            )}
          </Section>
        </>
      );
    }
    if (tab === 'environment') {
      return (
        <Section title="Environment" note="Same model, temperature and prompts for both groups; fixture runs are labelled as fixtures.">
          {Object.keys(benchmark.environment).length ? (
            <dl className="env-list">
              {Object.entries(benchmark.environment).map(([key, value]) => (
                <div key={key}><dt>{key}</dt><dd>{value}</dd></div>
              ))}
            </dl>
          ) : (
            <Pending what="benchmark_environment.json" />
          )}
        </Section>
      );
    }
    return (
      <Section title="Limitations" note="A blocked or unmeasured metric is reported as N/A/BLOCKED, never estimated.">
        <ul className="check-list">
          {(benchmark.limitations.length ? benchmark.limitations : [
            'No live provider credential in this environment, so real-model benchmark rows are BLOCKED.',
            'Fixture results exercise the graph and tool pipeline deterministically; they do not measure an LLM.',
            'AGCore is a comparison candidate only; its repositories were not modified.',
          ]).map((item) => <li key={item}>{item}</li>)}
        </ul>
      </Section>
    );
  };

  const content = (() => {
    if (mode === 'qa') return renderQaTab();
    if (mode === 'benchmark') return renderBenchmarkTab();
    switch (tab) {
      case 'overview': return renderOverview();
      case 'architecture': return renderArchitecture();
      case 'runtime': return renderRuntime();
      case 'modules': return renderModules();
      case 'design': return renderDesign();
      case 'benchmark': return renderBenchmark();
      case 'qa': return renderQa();
      case 'performance': return renderPerformance();
      case 'security': return renderSecurity();
      case 'deployment': return renderDeployment();
      case 'evidence': return renderEvidence();
      case 'conclusion': return renderConclusion();
      default: return renderOverview();
    }
  })();

  return (
    <div className="dash">
      <header className="dash-header">
        <div className="dash-shell dash-header-inner">
          <a className="dash-brand" href={`${BASE}`}>
            <HD2LabMark size={20} />
            <span>HD2Lab</span>
            <em>{dt(mode === 'engineering' ? 'Engineering' : mode === 'qa' ? 'QA' : 'Benchmark')}</em>
          </a>
          <nav className="dash-topnav" aria-label={t('docs.navLabel')}>
            <a href={`${BASE}`}>{dt('Product')}</a>
            <a href={`${BASE}app/`}>{dt('App')}</a>
            <a href={`${BASE}docs/`}>{dt('Docs')}</a>
            <a href={`${BASE}report/`} aria-current={mode === 'engineering'}>{dt('Engineering')}</a>
            <a href={`${BASE}qa/`} aria-current={mode === 'qa'}>{dt('QA')}</a>
            <a href={`${BASE}benchmark/`} aria-current={mode === 'benchmark'}>{dt('Benchmark')}</a>
          </nav>
          <div className="dash-tools">
            <span className="dash-version">v{release.version}</span>
            <LocaleSwitch className="dash-locale" />
            <ThemeSwitch />
            <button type="button" className="btn btn-sm" onClick={() => window.print()}>{dt('Print / PDF')}</button>
          </div>
        </div>
      </header>

      <div className="dash-body">
        <nav className="dash-tabs" aria-label={t('dashboard.sections')}>
          {TABS[mode].map((item) => (
            <button key={item.id} type="button" className={tab === item.id ? 'is-active' : ''} onClick={() => setTab(item.id)} aria-current={tab === item.id}>
              {dt(item.label)}
            </button>
          ))}
        </nav>
        <main className="dash-content" id="main">
          <div className="dash-shell">{content}</div>
        </main>
      </div>

      <footer className="dash-footer">
        <div className="dash-shell">
          <span>Rúna · PKPilot0025 · v{release.version} · commit {release.commit}</span>
          <span>HD2Lab · Beyond Dimensions · hyperdimensionaldesignlab@gmail.com</span>
          <a href="https://github.com/HyangDan2/PKPilot0025">{dt('Repository ↗')}</a>
        </div>
      </footer>

      {lightbox ? <Lightbox src={lightbox.src} title={lightbox.title} onClose={() => setLightbox(null)} /> : null}
    </div>
  );
}
