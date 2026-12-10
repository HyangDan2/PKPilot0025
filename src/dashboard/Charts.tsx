import { useMemo } from 'react';
import { useDashT } from '../i18n/dashboard';

export type Datum = { label: string; value: number; color?: string; note?: string };

const PALETTE = ['#A78BFA', '#67E8F9', '#4ADE80', '#FBBF24', '#F87171', '#F472B6', '#60A5FA', '#A3E635'];

function colorFor(index: number, given?: string): string {
  return given ?? PALETTE[index % PALETTE.length];
}

export function BarChart({ data, unit = '', max, height = 210, horizontal = false }: { data: Datum[]; unit?: string; max?: number; height?: number; horizontal?: boolean }) {
  const biggest = max ?? Math.max(1, ...data.map((item) => item.value));
  if (!data.length) return <p className="chart-empty">No measured data yet.</p>;
  if (horizontal) {
    return (
      <div className="hbar-chart">
        {data.map((item, index) => (
          <div className="hbar-row" key={item.label}>
            <span className="hbar-label" title={item.label}>{item.label}</span>
            <span className="hbar-track">
              <span className="hbar-fill" style={{ width: `${(item.value / biggest) * 100}%`, background: colorFor(index, item.color) }} />
            </span>
            <span className="hbar-value">
              {item.value}
              {unit}
            </span>
          </div>
        ))}
      </div>
    );
  }
  const width = Math.max(360, data.length * 120);
  const pad = { top: 26, right: 12, bottom: 38, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const barW = Math.max(8, plotW / data.length - 12);
  return (
    <svg className="bar-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={data.map((item) => `${item.label} ${item.value}${unit}`).join(', ')}>
      {[0, 0.5, 1].map((tick) => (
        <g key={tick}>
          <line x1={pad.left} x2={width - pad.right} y1={pad.top + plotH * (1 - tick)} y2={pad.top + plotH * (1 - tick)} stroke="var(--line)" />
          <text x={pad.left - 8} y={pad.top + plotH * (1 - tick) + 4} textAnchor="end" className="chart-axis">{Math.round(biggest * tick)}</text>
        </g>
      ))}
      {data.map((item, index) => {
        const h = Math.max(1, (item.value / biggest) * plotH);
        const x = pad.left + (plotW / data.length) * index + (plotW / data.length - barW) / 2;
        return (
          <g key={item.label}>
            <rect x={x} y={pad.top + plotH - h} width={barW} height={h} fill={colorFor(index, item.color)} rx="1" />
            <text x={x + barW / 2} y={pad.top + plotH - h - 5} textAnchor="middle" className="chart-value">{item.value}{unit}</text>
            <text x={x + barW / 2} y={pad.top + plotH + 16} textAnchor="middle" className="chart-axis">{item.label.length > 10 ? `${item.label.slice(0, 9)}…` : item.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function Donut({ segments, size = 150, centerLabel, centerValue }: { segments: Datum[]; size?: number; centerLabel?: string; centerValue?: string }) {
  const total = segments.reduce((sum, item) => sum + item.value, 0) || 1;
  let angle = -Math.PI / 2;
  const radius = size / 2 - 10;
  const inner = radius * 0.62;
  const arcs = segments.map((segment, index) => {
    const sweep = (segment.value / total) * Math.PI * 2;
    const x1 = size / 2 + radius * Math.cos(angle);
    const y1 = size / 2 + radius * Math.sin(angle);
    const x2 = size / 2 + radius * Math.cos(angle + sweep);
    const y2 = size / 2 + radius * Math.sin(angle + sweep);
    const xi2 = size / 2 + inner * Math.cos(angle + sweep);
    const yi2 = size / 2 + inner * Math.sin(angle + sweep);
    const xi1 = size / 2 + inner * Math.cos(angle);
    const yi1 = size / 2 + inner * Math.sin(angle);
    const large = sweep > Math.PI ? 1 : 0;
    const path = `M ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2} L ${xi2} ${yi2} A ${inner} ${inner} 0 ${large} 0 ${xi1} ${yi1} Z`;
    angle += sweep;
    return { path, color: colorFor(index, segment.color), label: segment.label, value: segment.value };
  });
  return (
    <div className="donut-wrap">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={segments.map((s) => `${s.label} ${s.value}`).join(', ')}>
        {arcs.map((arc) => (
          <path key={arc.label} d={arc.path} fill={arc.color} />
        ))}
        <text x={size / 2} y={size / 2 - 2} textAnchor="middle" className="donut-value">{centerValue ?? total}</text>
        {centerLabel ? <text x={size / 2} y={size / 2 + 14} textAnchor="middle" className="donut-label">{centerLabel}</text> : null}
      </svg>
      <ul className="donut-legend">
        {segments.map((segment, index) => (
          <li key={segment.label}>
            <i style={{ background: colorFor(index, segment.color) }} />
            <span>{segment.label}</span>
            <strong>{segment.value}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LineChart({ points, height = 180, unit = 'ms', label = '' }: { points: Array<{ x: string | number; y: number }>; height?: number; unit?: string; label?: string }) {
  if (!points.length) return <p className="chart-empty">No measured data yet.</p>;
  const width = 560;
  const pad = { top: 14, right: 14, bottom: 26, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const maxY = Math.max(1, ...points.map((point) => point.y));
  const step = points.length > 1 ? plotW / (points.length - 1) : 0;
  const coords = points.map((point, index) => ({
    cx: pad.left + index * step,
    cy: pad.top + plotH - (point.y / maxY) * plotH,
    label: String(point.x),
  }));
  const path = coords.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.cx.toFixed(1)} ${point.cy.toFixed(1)}`).join(' ');
  return (
    <svg className="line-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${label} over ${points.length} runs, maximum ${maxY}${unit}`}>
      {[0, 0.5, 1].map((tick) => (
        <g key={tick}>
          <line x1={pad.left} x2={width - pad.right} y1={pad.top + plotH * (1 - tick)} y2={pad.top + plotH * (1 - tick)} stroke="var(--line)" />
          <text x={pad.left - 8} y={pad.top + plotH * (1 - tick) + 4} textAnchor="end" className="chart-axis">{Math.round(maxY * tick)}{tick === 1 ? unit : ''}</text>
        </g>
      ))}
      <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2" />
      {coords.map((point) => (
        <circle key={point.label} cx={point.cx} cy={point.cy} r="2.4" fill="var(--accent)" />
      ))}
      <text x={pad.left} y={height - 6} className="chart-axis">{points[0]?.x}</text>
      <text x={width - pad.right} y={height - 6} textAnchor="end" className="chart-axis">{points[points.length - 1]?.x}</text>
    </svg>
  );
}

export function TimelineBars({ data, unit = 'ms' }: { data: Datum[]; unit?: string }) {
  const max = Math.max(1, ...data.map((item) => item.value));
  if (!data.length) return <p className="chart-empty">No run timeline recorded yet.</p>;
  return (
    <div className="timeline-bars">
      {data.map((item, index) => (
        <div className="timeline-bar-row" key={`${item.label}-${index}`}>
          <span className="timeline-bar-label">{item.label}</span>
          <span className="timeline-bar-track">
            <span className="timeline-bar-fill" style={{ width: `${Math.max(2, (item.value / max) * 100)}%`, background: colorFor(index, item.color) }} />
          </span>
          <span className="timeline-bar-value">{item.value}{unit}</span>
        </div>
      ))}
    </div>
  );
}

export function Stat({ label, value, hint, tone = '' }: { label: string; value: string | number; hint?: string; tone?: string }) {
  const dt = useDashT();
  return (
    <div className={`stat-card ${tone}`}>
      <span className="stat-label">{dt(label)}</span>
      <strong className="stat-value">{value}</strong>
      {hint ? <span className="stat-hint">{dt(hint)}</span> : null}
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const normalized = status.toUpperCase();
  const tone = normalized === 'PASS' ? 'ok' : normalized === 'FAIL' ? 'bad' : normalized === 'BLOCKED' ? 'warn' : normalized === 'N/A' ? 'na' : 'neutral';
  const label = useMemo(() => (normalized === 'NOT RUN' ? 'NOT RUN' : normalized), [normalized]);
  return <span className={`status-pill status-${tone}`}>{label}</span>;
}

export function Matrix({ rows, columns, cells }: { rows: string[]; columns: string[]; cells: Array<{ row: string; column: string; status: string; note?: string }> }) {
  const lookup = new Map(cells.map((cell) => [`${cell.row}|${cell.column}`, cell]));
  return (
    <div className="matrix-wrap">
      <table className="data-table matrix">
        <thead>
          <tr>
            <th />
            {columns.map((column) => (
              <th key={column}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row}>
              <th scope="row">{row}</th>
              {columns.map((column) => {
                const cell = lookup.get(`${row}|${column}`);
                const status = cell?.status ?? 'N/A';
                const tone = status === 'PASS' ? 'ok' : status === 'FAIL' ? 'bad' : status === 'BLOCKED' ? 'warn' : 'na';
                return (
                  <td key={column} title={cell?.note ?? status}>
                    <span className={`matrix-cell matrix-${tone}`}>{status === 'PASS' ? '✓' : status === 'FAIL' ? '✕' : status === 'BLOCKED' ? '!' : '·'}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
