import { z } from 'zod';
import type { ToolDefinition } from './types';

const PALETTE = ['#8B6CE8', '#22D3EE', '#F59E0B', '#34D399', '#F472B6', '#60A5FA', '#A3E635', '#FB923C'];

export type ChartSpec = {
  type: 'line' | 'bar' | 'area' | 'pie';
  title: string;
  xLabel?: string;
  yLabel?: string;
  categories: string[];
  series: Array<{ name: string; values: number[] }>;
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function niceScale(minValue: number, maxValue: number, tickCount = 5) {
  let min = minValue;
  let max = maxValue;
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1, ticks: [0, 0.5, 1] };
  if (min === max) {
    min = min === 0 ? 0 : min - Math.abs(min) * 0.1;
    max = max === 0 ? 1 : max + Math.abs(max) * 0.1;
  }
  const span = max - min;
  const rawStep = span / tickCount;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const residual = rawStep / magnitude;
  const step = (residual >= 5 ? 10 : residual >= 2 ? 5 : residual >= 1 ? 2 : 1) * magnitude;
  const niceMin = Math.floor(min / step) * step;
  const niceMax = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = niceMin; value <= niceMax + step / 2; value += step) {
    ticks.push(Math.round(value * 1e6) / 1e6);
  }
  return { min: niceMin, max: niceMax, ticks };
}

function formatTick(value: number): string {
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '');
}

function shorten(label: string, max = 12): string {
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}

export function renderChartSvg(spec: ChartSpec, width = 820, height = 440): string {
  const title = escapeXml(spec.title);
  if (spec.type === 'pie') {
    return renderPie(spec, width, height, title);
  }
  const margin = { top: 56, right: 28, bottom: 64, left: 64 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;
  const all = spec.series.flatMap((series) => series.values);
  const hasNegative = all.some((value) => value < 0);
  const scale = niceScale(hasNegative ? Math.min(0, ...all) : Math.min(0, ...all), Math.max(0, ...all), 5);
  const span = scale.max - scale.min || 1;
  const x = (index: number) => margin.left + (spec.categories.length === 1 ? plotW / 2 : (index / (spec.categories.length - 1)) * plotW);
  const y = (value: number) => margin.top + plotH - ((value - scale.min) / span) * plotH;
  const bandWidth = plotW / Math.max(1, spec.categories.length);
  const barWidth = Math.max(2, (bandWidth * 0.7) / Math.max(1, spec.series.length));

  const grid = scale.ticks
    .map(
      (tick) =>
        `<line x1="${margin.left}" x2="${width - margin.right}" y1="${y(tick).toFixed(1)}" y2="${y(tick).toFixed(1)}" stroke="#94A3B8" stroke-opacity="0.22"/>` +
        `<text x="${margin.left - 10}" y="${(y(tick) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#94A3B8">${formatTick(tick)}</text>`,
    )
    .join('');

  const xLabels = spec.categories
    .map((category, index) => {
      const cx = spec.type === 'bar' ? margin.left + bandWidth * index + bandWidth / 2 : x(index);
      const rotate = spec.categories.length > 8;
      const transform = rotate ? ` transform="rotate(-28 ${cx.toFixed(1)} ${margin.top + plotH + 18})"` : '';
      return `<text x="${cx.toFixed(1)}" y="${margin.top + plotH + 18}" text-anchor="${rotate ? 'end' : 'middle'}" font-size="11" fill="#94A3B8"${transform}>${escapeXml(shorten(category))}</text>`;
    })
    .join('');

  const seriesSvg = spec.series
    .map((series, seriesIndex) => {
      const color = PALETTE[seriesIndex % PALETTE.length];
      if (spec.type === 'bar') {
        return series.values
          .map((value, index) => {
            const cx = margin.left + bandWidth * index + bandWidth / 2 - (barWidth * spec.series.length) / 2 + barWidth * seriesIndex;
            const top = Math.min(y(value), y(0));
            const h = Math.max(1, Math.abs(y(value) - y(0)));
            return `<rect x="${cx.toFixed(1)}" y="${top.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${h.toFixed(1)}" fill="${color}" rx="1"/>`;
          })
          .join('');
      }
      const points = series.values.map((value, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
      if (spec.type === 'area') {
        const areaPoints = `${margin.left},${y(0).toFixed(1)} ${points} ${x(spec.categories.length - 1).toFixed(1)},${y(0).toFixed(1)}`;
        return `<polygon points="${areaPoints}" fill="${color}" fill-opacity="0.18"/><polyline points="${points}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round"/>`;
      }
      const dots = series.values
        .map((value, index) => `<circle cx="${x(index).toFixed(1)}" cy="${y(value).toFixed(1)}" r="2.6" fill="${color}"/>`)
        .join('');
      return `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round"/>${dots}`;
    })
    .join('');

  const legend = spec.series
    .map(
      (series, index) =>
        `<rect x="${margin.left + index * 132}" y="30" width="10" height="10" fill="${PALETTE[index % PALETTE.length]}" rx="1"/>` +
        `<text x="${margin.left + index * 132 + 16}" y="39" font-size="11" fill="#94A3B8">${escapeXml(shorten(series.name, 16))}</text>`,
    )
    .join('');

  const axisLabels = [
    spec.xLabel ? `<text x="${margin.left + plotW / 2}" y="${height - 12}" text-anchor="middle" font-size="11" fill="#94A3B8">${escapeXml(spec.xLabel)}</text>` : '',
    spec.yLabel
      ? `<text x="16" y="${margin.top + plotH / 2}" transform="rotate(-90 16 ${margin.top + plotH / 2})" text-anchor="middle" font-size="11" fill="#94A3B8">${escapeXml(spec.yLabel)}</text>`
      : '',
  ].join('');

  const zeroLine = scale.min < 0 ? `<line x1="${margin.left}" x2="${width - margin.right}" y1="${y(0)}" y2="${y(0)}" stroke="#94A3B8" stroke-opacity="0.5"/>` : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${title}">
<title>${title}</title>
<desc>${escapeXml(spec.type)} chart with ${spec.categories.length} categories and ${spec.series.length} series.</desc>
<text x="${margin.left}" y="26" font-size="15" font-weight="600" fill="#94A3B8" font-family="Arial, Noto Sans KR, sans-serif">${title}</text>
${legend}
${grid}
${zeroLine}
${seriesSvg}
${xLabels}
${axisLabels}
</svg>`;
}

function renderPie(spec: ChartSpec, width: number, height: number, title: string): string {
  const series = spec.series[0];
  if (!series) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><title>${title}</title></svg>`;
  const values = series.values.map((value) => Math.max(0, value));
  const total = values.reduce((sum, value) => sum + value, 0) || 1;
  const cx = width * 0.34;
  const cy = height * 0.55;
  const radius = Math.min(width, height) * 0.3;
  let angle = -Math.PI / 2;
  const slices = values
    .map((value, index) => {
      const sweep = (value / total) * Math.PI * 2;
      const x1 = cx + radius * Math.cos(angle);
      const y1 = cy + radius * Math.sin(angle);
      const x2 = cx + radius * Math.cos(angle + sweep);
      const y2 = cy + radius * Math.sin(angle + sweep);
      const large = sweep > Math.PI ? 1 : 0;
      const path =
        sweep >= Math.PI * 2 - 1e-6
          ? `M ${cx} ${cy - radius} A ${radius} ${radius} 0 1 1 ${cx - 0.01} ${cy - radius} Z`
          : `M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${radius} ${radius} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`;
      angle += sweep;
      return `<path d="${path}" fill="${PALETTE[index % PALETTE.length]}" stroke="none"/>`;
    })
    .join('');
  const legend = values
    .map((value, index) => {
      const percent = ((value / total) * 100).toFixed(1);
      const ly = 90 + index * 26;
      return `<rect x="${width * 0.66}" y="${ly - 10}" width="10" height="10" fill="${PALETTE[index % PALETTE.length]}" rx="1"/>` +
        `<text x="${width * 0.66 + 18}" y="${ly}" font-size="12" fill="#94A3B8">${escapeXml(shorten(spec.categories[index] ?? '', 18))} — ${formatTick(value)} (${percent}%)</text>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${title}">
<title>${title}</title>
<text x="28" y="32" font-size="15" font-weight="600" fill="#94A3B8" font-family="Arial, Noto Sans KR, sans-serif">${title}</text>
${slices}
${legend}
</svg>`;
}

const inputSchema = z.object({
  type: z.enum(['line', 'bar', 'area', 'pie']).describe('Chart type.'),
  title: z.string().min(1).max(120).describe('Chart title.'),
  categories: z.array(z.string()).min(1).max(200).describe('X-axis categories (or slice labels for pie).'),
  series: z
    .array(
      z.object({
        name: z.string().min(1).max(60),
        values: z.array(z.number()).min(1).max(200),
      }),
    )
    .min(1)
    .max(8)
    .describe('One or more numeric series; each values array must match categories length.'),
  xLabel: z.string().optional(),
  yLabel: z.string().optional(),
});

const outputSchema = z.object({
  type: z.string(),
  title: z.string(),
  points: z.number(),
  categories: z.number(),
  series: z.number(),
  svgPath: z.string(),
  specPath: z.string(),
  note: z.string().optional(),
});

export const createChartTool: ToolDefinition<z.infer<typeof inputSchema>, z.infer<typeof outputSchema>> = {
  name: 'create_chart',
  title: 'Create chart',
  description:
    'Render a line, bar, area or pie chart from numeric data as an SVG, draw it in the conversation, and save both the SVG and its JSON spec into the workspace under charts/.',
  inputSchema,
  outputSchema,
  permission: 'write',
  async execute(args, ctx) {
    for (const series of args.series) {
      if (series.values.length !== args.categories.length) {
        throw new Error(`Series "${series.name}" has ${series.values.length} values but there are ${args.categories.length} categories`);
      }
    }
    if (args.type === 'pie' && args.series.length > 1) {
      throw new Error('Pie charts support a single series');
    }
    if ([...args.categories, ...args.series.map((s) => s.name)].some((label) => label.length > 60)) {
      throw new Error('Labels must be 60 characters or fewer');
    }
    const spec: ChartSpec = {
      type: args.type,
      title: args.title,
      categories: args.categories,
      series: args.series,
      ...(args.xLabel ? { xLabel: args.xLabel } : {}),
      ...(args.yLabel ? { yLabel: args.yLabel } : {}),
    };
    const svg = renderChartSvg(spec);
    const slugBase =
      args.title
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^a-z0-9가-힣ぁ-んァ-ン一-龥]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'chart';
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
    let svgPath = `charts/${slugBase}-${stamp}.svg`;
    let suffix = 2;
    while (await ctx.workspace.fileExists(svgPath)) {
      svgPath = `charts/${slugBase}-${stamp}-${suffix}.svg`;
      suffix += 1;
    }
    const specPath = svgPath.replace(/\.svg$/, '.json');
    let note: string | undefined;
    try {
      await ctx.workspace.writeFile(svgPath, svg, { mime: 'image/svg+xml' });
      await ctx.workspace.writeFile(specPath, JSON.stringify(spec, null, 2), { mime: 'application/json' });
    } catch (error) {
      note = `Chart rendered, but saving to the workspace failed: ${(error as Error).message}`;
    }
    const points = args.categories.length * args.series.length;
    return {
      content: `${args.type} chart "${args.title}" with ${args.series.length} series × ${args.categories.length} categories. Saved to ${svgPath}${note ? ` (${note})` : ''}`,
      data: {
        type: args.type,
        title: args.title,
        points,
        categories: args.categories.length,
        series: args.series.length,
        svgPath,
        specPath,
        ...(note ? { note } : {}),
      },
      artifact: { kind: 'chart', spec, svg },
    };
  },
};
