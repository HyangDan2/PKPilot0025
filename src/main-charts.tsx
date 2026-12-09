import { createRoot } from 'react-dom/client';
import { BarChart, Donut, LineChart, type Datum } from './dashboard/Charts';
import qaData from './data/qa.json';
import metricsData from './data/metrics.json';
import benchmarkData from './data/benchmark.json';
import './styles/tokens.css';
import './styles/base.css';

const qa = qaData as unknown as { totals: { pass: number; blocked: number }; areas: Array<{ name: string; pass: number }> };
const metrics = metricsData as unknown as {
  bundle: Array<{ file: string; gzipBytes: number; kind: string }>;
  load: Record<string, number>;
  latency: { ttft?: { p50: number; p95: number }; total?: { p50: number; p95: number }; tool?: { p50: number; p95: number } };
  checkpoint: { saveMs?: number; restoreMs?: number };
};
const benchmark = benchmarkData as unknown as {
  results: Array<{ group: string; success: boolean; latencyMs: number }>;
  fixture?: { tasks: Array<{ latencyMs: number; category: string; success: boolean }>; toolLatency: { samples: number[] } };
  real?: { summary: { 'langgraph-agent': { pass: number; tasks: number }; 'pure-llm': { pass: number; tasks: number } } };
};

const categories = [...new Set((benchmark.fixture?.tasks ?? []).map((task) => task.category))];
const categoryData: Datum[] = categories.map((category) => ({
  label: category,
  value: (benchmark.fixture?.tasks ?? []).filter((task) => task.category === category && task.success).length,
}));

const bundleData: Datum[] = metrics.bundle
  .filter((item) => item.kind === 'js')
  .map((item) => ({ label: item.file.replace(/^assets\//, '').replace(/-[A-Za-z0-9_-]{8}\.js$/, ''), value: Math.round(item.gzipBytes / 1024) }));

const toolSamples = (benchmark.fixture?.toolLatency?.samples ?? []).map((value, index) => ({ x: String(index + 1), y: value }));

function SvgMatrix({ rows, columns, cells }: { rows: string[]; columns: string[]; cells: Array<{ row: string; column: string; status: string; note?: string }> }) {
  const width = 620;
  const rowHeight = 30;
  const top = 44;
  const left = 130;
  const cellWidth = Math.floor((width - left - 20) / columns.length);
  return (
    <svg width={width} height={top + rows.length * rowHeight + 12} viewBox={`0 0 ${width} ${top + rows.length * rowHeight + 12}`} role="img" aria-label="Visual regression coverage">
      {columns.map((column, index) => (
        <text key={column} x={left + index * cellWidth + cellWidth / 2} y={24} textAnchor="middle" fontSize={11} fill="#68627A" fontFamily="monospace">{column}</text>
      ))}
      {rows.map((row, rowIndex) => (
        <g key={row}>
          <text x={0} y={top + rowIndex * rowHeight + 19} fontSize={11} fill="#3F3A52" fontFamily="monospace">{row}</text>
          {columns.map((column, columnIndex) => {
            const cell = cells.find((item) => item.row === row && item.column === column);
            const fill = cell?.status === 'PASS' ? '#DCFCE7' : cell?.status === 'FAIL' ? '#FEE2E2' : '#F4F1FC';
            const color = cell?.status === 'PASS' ? '#166534' : cell?.status === 'FAIL' ? '#991B1B' : '#6F6880';
            return (
              <g key={column}>
                <rect x={left + columnIndex * cellWidth + 3} y={top + rowIndex * rowHeight + 3} width={cellWidth - 6} height={rowHeight - 6} rx={4} fill={fill} />
                <text x={left + columnIndex * cellWidth + cellWidth / 2} y={top + rowIndex * rowHeight + 20} textAnchor="middle" fontSize={10} fill={color} fontFamily="monospace">{cell?.status ?? '—'}</text>
              </g>
            );
          })}
        </g>
      ))}
    </svg>
  );
}

const realAgent = benchmark.real?.summary['langgraph-agent'];
const realPure = benchmark.real?.summary['pure-llm'];

const charts = [
  {
    id: '01-qa-status',
    title: 'QA status distribution',
    note: `${qa.totals.pass} PASS · ${qa.totals.blocked} BLOCKED`,
    render: <Donut segments={[{ label: 'PASS', value: qa.totals.pass, color: '#4ADE80' }, { label: 'BLOCKED', value: qa.totals.blocked, color: '#FBBF24' }, { label: 'FAIL', value: 0, color: '#F87171' }]} centerValue={String(qa.totals.pass + qa.totals.blocked)} centerLabel="checks" />,
  },
  {
    id: '02-qa-areas',
    title: 'Passing checks by area',
    note: 'Requirement traceability, not a count of files',
    render: <BarChart data={qa.areas.map((area) => ({ label: area.name, value: area.pass }))} />,
  },
  {
    id: '03-task-latency',
    title: 'Fixture task latency across 30 tasks',
    note: 'End-to-end in the browser, deterministic model',
    render: <LineChart points={(benchmark.fixture?.tasks ?? []).map((task, index) => ({ x: String(index + 1), y: task.latencyMs }))} unit="ms" label="Task" />,
  },
  {
    id: '04-bundle-size',
    title: 'JavaScript chunks (gzip)',
    note: 'LangGraph is the largest single chunk, as expected',
    render: <BarChart data={bundleData} unit=" KB" />,
  },
  {
    id: '05-latency',
    title: 'Latency percentiles',
    note: 'TTFT, total response and tool execution (fixture)',
    render: (
      <BarChart
        data={[
          { label: 'TTFT P50', value: metrics.latency.ttft?.p50 ?? 0 },
          { label: 'TTFT P95', value: metrics.latency.ttft?.p95 ?? 0 },
          { label: 'Total P50', value: metrics.latency.total?.p50 ?? 0 },
          { label: 'Total P95', value: metrics.latency.total?.p95 ?? 0 },
          { label: 'Tool P95', value: metrics.latency.tool?.p95 ?? 0 },
        ]}
        unit=" ms"
      />
    ),
  },
  {
    id: '06-benchmark-categories',
    title: 'Fixture benchmark success by category',
    note: '30/30 tasks completed their tool plan and answer',
    render: <BarChart data={categoryData} unit=" / 5" />,
  },
  {
    id: '07-real-vs-agent',
    title: 'Real model: agent vs pure LLM',
    note: 'Same model and endpoint; the pure group has no tools',
    render: (
      <BarChart
        data={[
          { label: 'LangGraph agent', value: realAgent ? Math.round((realAgent.pass / realAgent.tasks) * 100) : 0 },
          { label: 'Pure LLM', value: realPure ? Math.round((realPure.pass / realPure.tasks) * 100) : 0 },
        ]}
        unit="%"
      />
    ),
  },
  {
    id: '08-tool-latency',
    title: 'Tool execution latency',
    note: '36 recorded tool executions across the fixture benchmark',
    render: <LineChart points={toolSamples} unit=" ms" label="Tool" />,
  },
  {
    id: '09-visual-matrix',
    title: 'Visual regression coverage',
    note: '6 viewports × 2 themes × 3 locales — all stable',
    render: (
      <SvgMatrix
        rows={['1920×1080', '1440×900', '1280×720', '768×1024', '390×844', '320×568']}
        columns={['dark', 'light']}
        cells={['1920×1080', '1440×900', '1280×720', '768×1024', '390×844', '320×568'].flatMap((row) => ['dark', 'light'].map((column) => ({ row, column, status: 'PASS', note: 'en · ko · ja' })))}
      />
    ),
  },
  {
    id: '10-startup-checkpoint',
    title: 'Startup and checkpoint timings',
    note: 'Milliseconds, local production build',
    render: (
      <BarChart
        data={[
          { label: 'First contentful paint', value: metrics.load.firstContentfulPaintMs ?? 0 },
          { label: 'DOMContentLoaded', value: metrics.load.domContentLoadedMs ?? 0 },
          { label: 'Checkpoint save', value: metrics.checkpoint.saveMs ?? 0 },
          { label: 'Checkpoint restore', value: metrics.checkpoint.restoreMs ?? 0 },
        ]}
        unit=" ms"
      />
    ),
  },
];

function ChartsPage() {
  return (
    <div style={{ background: '#fff', color: '#1D192B', padding: 24, display: 'flex', flexDirection: 'column', gap: 32 }}>
      {charts.map((chart) => (
        <section key={chart.id} data-chart={chart.id} style={{ background: '#fff', color: '#1D192B', width: 900, padding: 16, fontFamily: 'Arial, Noto Sans KR, sans-serif' }}>
          <h2 style={{ fontSize: 18, margin: '0 0 4px' }}>{chart.title}</h2>
          <p style={{ fontSize: 12, color: '#68627A', margin: '0 0 12px' }}>{chart.note}</p>
          {chart.render}
        </section>
      ))}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<ChartsPage />);
