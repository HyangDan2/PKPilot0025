import { z } from 'zod';
import type { ToolDefinition } from './types';

export type ParsedCsv = { headers: string[]; rows: string[][] };

/** RFC4180-style CSV parser: quoted fields, escaped quotes, CRLF. */
export function parseCsv(text: string): ParsedCsv {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const input = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }
  if (rows.length === 0) throw new Error('CSV is empty');
  const headers = rows[0].map((header, index) => header.trim() || `column_${index + 1}`);
  const body = rows.slice(1).map((r) => {
    const copy = r.slice(0, headers.length);
    while (copy.length < headers.length) copy.push('');
    return copy;
  });
  return { headers, rows: body };
}

function numeric(values: string[]): number[] {
  const out: number[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    const num = Number(trimmed.replace(/,/g, ''));
    if (!Number.isFinite(num)) return [];
    out.push(num);
  }
  return out;
}

function stats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((acc, value) => acc + value, 0);
  const mean = sum / values.length;
  const variance = values.reduce((acc, value) => acc + (value - mean) ** 2, 0) / values.length;
  const median =
    sorted.length % 2 === 1
      ? sorted[(sorted.length - 1) / 2]
      : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  return {
    count: values.length,
    sum: round(sum),
    mean: round(mean),
    median: round(median),
    min: round(sorted[0]),
    max: round(sorted[sorted.length - 1]),
    stddev: round(Math.sqrt(variance)),
  };
}

function round(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

const inputSchema = z.object({
  csv: z.string().describe('CSV text including a header row.'),
  operation: z.enum(['describe', 'head', 'unique', 'group_by']).describe('describe: summary statistics; head: first rows; unique: value counts; group_by: aggregate by a column.'),
  column: z.string().optional().describe('Column for unique.'),
  groupBy: z.string().optional().describe('Grouping column for group_by.'),
  valueColumn: z.string().optional().describe('Numeric column for group_by aggregates.'),
  aggregate: z.enum(['count', 'sum', 'mean', 'min', 'max']).optional().describe('Aggregate for group_by.'),
  limit: z.number().int().positive().optional().describe('Maximum rows/values to return (default 10).'),
});

const outputSchema = z.object({
  operation: z.string(),
  rowCount: z.number(),
  columns: z.array(z.string()),
  summary: z.record(z.string(), z.unknown()).optional(),
  rows: z.array(z.record(z.string(), z.string())).optional(),
  values: z.array(z.object({ value: z.string(), count: z.number() })).optional(),
  groups: z.array(z.object({ key: z.string(), value: z.number(), count: z.number() })).optional(),
});

export const csvAnalyzeTool: ToolDefinition<z.infer<typeof inputSchema>, z.infer<typeof outputSchema>> = {
  name: 'csv_analyze',
  title: 'CSV analysis',
  description:
    'Parse CSV text and compute real statistics (count, sum, mean, median, min, max, stddev), value frequencies or grouped aggregates. Numbers are returned, not guessed.',
  inputSchema,
  outputSchema,
  permission: 'read',
  async execute(args) {
    const { headers, rows } = parseCsv(args.csv);
    if (rows.length > 50_000) throw new Error('CSV has more than 50,000 rows');
    const limit = args.limit ?? 10;
    const columnIndex = (name: string) => {
      const index = headers.indexOf(name);
      if (index === -1) throw new Error(`Unknown column: ${name}. Columns: ${headers.join(', ')}`);
      return index;
    };
    if (args.operation === 'head') {
      const sample = rows.slice(0, limit).map((row) => Object.fromEntries(headers.map((header, i) => [header, row[i] ?? ''])));
      return {
        content: JSON.stringify(sample, null, 2),
        data: { operation: 'head', rowCount: rows.length, columns: headers, rows: sample },
      };
    }
    if (args.operation === 'unique') {
      if (!args.column) throw new Error('unique requires `column`');
      const index = columnIndex(args.column);
      const counts = new Map<string, number>();
      for (const row of rows) {
        const value = (row[index] ?? '').trim() || '(empty)';
        counts.set(value, (counts.get(value) ?? 0) + 1);
      }
      const values = [...counts.entries()]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, limit);
      return {
        content: values.map((v) => `${v.value}: ${v.count}`).join('\n'),
        data: { operation: 'unique', rowCount: rows.length, columns: headers, values },
      };
    }
    if (args.operation === 'group_by') {
      if (!args.groupBy) throw new Error('group_by requires `groupBy`');
      const groupIndex = columnIndex(args.groupBy);
      const aggregate = args.aggregate ?? 'count';
      const valueIndex = args.valueColumn ? columnIndex(args.valueColumn) : -1;
      const buckets = new Map<string, number[]>();
      for (const row of rows) {
        const key = (row[groupIndex] ?? '').trim() || '(empty)';
        if (aggregate === 'count') {
          buckets.set(key, [...(buckets.get(key) ?? []), 1]);
        } else {
          if (valueIndex === -1) throw new Error(`${aggregate} requires \`valueColumn\``);
          const num = Number((row[valueIndex] ?? '').replace(/,/g, ''));
          if (!Number.isFinite(num)) continue;
          buckets.set(key, [...(buckets.get(key) ?? []), num]);
        }
      }
      const groups = [...buckets.entries()]
        .map(([key, values]) => {
          const s = stats(values);
          const value =
            aggregate === 'count'
              ? values.length
              : aggregate === 'sum'
                ? s.sum
                : aggregate === 'mean'
                  ? s.mean
                  : aggregate === 'min'
                    ? s.min
                    : s.max;
          return { key, value, count: values.length };
        })
        .sort((a, b) => b.value - a.value)
        .slice(0, limit);
      return {
        content: groups.map((g) => `${g.key}: ${g.value} (n=${g.count})`).join('\n'),
        data: { operation: 'group_by', rowCount: rows.length, columns: headers, groups },
      };
    }

    // describe
    const summary: Record<string, unknown> = {};
    headers.forEach((header, index) => {
      const values = rows.map((row) => row[index] ?? '');
      const nums = numeric(values);
      const nonEmpty = values.filter((value) => value.trim().length > 0).length;
      if (nums.length > 0 && nums.length === nonEmpty) {
        summary[header] = { type: 'number', nullCount: values.length - nonEmpty, ...stats(nums) };
      } else {
        const counts = new Map<string, number>();
        for (const value of values) {
          const key = value.trim() || '(empty)';
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([value, count]) => ({ value, count }));
        summary[header] = { type: 'category', distinct: counts.size, nullCount: values.length - nonEmpty, top };
      }
    });
    const lines = [`Rows: ${rows.length}`];
    for (const [header, info] of Object.entries(summary)) {
      const item = info as { type: string; mean?: number; sum?: number; min?: number; max?: number; distinct?: number };
      if (item.type === 'number') {
        lines.push(`${header}: mean=${item.mean}, sum=${item.sum}, min=${item.min}, max=${item.max}`);
      } else {
        lines.push(`${header}: ${item.distinct} distinct values`);
      }
    }
    return {
      content: lines.join('\n'),
      data: { operation: 'describe', rowCount: rows.length, columns: headers, summary },
    };
  },
};
