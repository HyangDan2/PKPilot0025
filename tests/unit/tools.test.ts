import { describe, it, expect } from 'vitest';
import { calculate, formatNumber } from '../../src/tools/calculator';
import { textProcessTool } from '../../src/tools/text';
import { jsonProcessTool } from '../../src/tools/json';
import { csvAnalyzeTool, parseCsv } from '../../src/tools/csv';
import { renderChartSvg, createChartTool } from '../../src/tools/chart';
import { zodToJsonSchema } from '../../src/tools/jsonSchema';
import { ALL_TOOLS, TOOL_NAMES, findTool, openAIToolSchemas } from '../../src/tools';
import { normalizePath } from '../../src/tools/types';
import { calculatorTool } from '../../src/tools/calculator';
import type { ToolContext, ToolWorkspace } from '../../src/tools/types';

function memoryWorkspace(): ToolWorkspace & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    async listFiles() {
      return [...files.entries()].map(([path, content]) => ({ path, name: path.split('/').pop()!, kind: 'file' as const, mime: 'text/plain', size: content.length, updatedAt: 1 }));
    },
    async readFile(path) {
      if (!files.has(path)) throw new Error(`not found: ${path}`);
      return { path, mime: 'text/plain', size: files.get(path)!.length, content: files.get(path)! };
    },
    async fileExists(path) {
      return files.has(path);
    },
    async writeFile(path, content) {
      const created = !files.has(path);
      files.set(path, content);
      return { path, size: content.length, created };
    },
    async searchFiles(query) {
      return [...files.entries()].filter(([, content]) => content.includes(query)).map(([path, content]) => ({ path, snippet: content }));
    },
  };
}

const ctx = (): ToolContext => ({
  workspace: memoryWorkspace(),
  sessionId: 's',
  workspaceId: 'w',
  allowlist: [],
  httpTimeoutMs: 1000,
  maxHttpBytes: 1000,
  maxReadBytes: 1000,
});

async function run(tool: { execute: (args: never, ctx: ToolContext) => Promise<{ data: unknown; content: string; artifact?: unknown }> }, args: unknown, context = ctx()) {
  return tool.execute(args as never, context);
}

describe('calculator', () => {
  it('evaluates arithmetic with precedence and functions', () => {
    expect(calculate('(1280 * 1.15) + sqrt(144)')).toBe(1484);
    expect(calculate('2 ^ 3 ^ 2')).toBe(512);
    expect(calculate('-3 + 2 * (4 - 1)')).toBe(3);
    expect(calculate('max(3, 9) + min(1, 2)')).toBe(10);
    expect(calculate('10 % 4')).toBe(2);
    expect(() => calculate('pi > 3')).toThrow();
  });

  it('rejects unsafe or malformed input without eval', () => {
    expect(() => calculate('process.exit(1)')).toThrow(/Unknown identifier|Unexpected/);
    expect(() => calculate('window.location')).toThrow();
    expect(() => calculate('1 / 0')).toThrow(/Division by zero/);
    expect(() => calculate('sqrt(-1)')).toThrow(/finite/);
    expect(() => calculate('1 +')).toThrow();
    expect(() => calculate('a'.repeat(501))).toThrow(/500/);
    const source = calculatorTool.execute.toString();
    expect(source).not.toContain('eval(');
    expect(source).not.toContain('new Function');
  });

  it('formats results without float noise', () => {
    expect(formatNumber(0.1 + 0.2)).toBe('0.3');
    expect(formatNumber(12)).toBe('12');
  });
});

describe('text_process', () => {
  it('handles every documented operation', async () => {
    expect((await run(textProcessTool, { operation: 'upper', text: 'ab' })).data).toMatchObject({ result: 'AB' });
    expect((await run(textProcessTool, { operation: 'length', text: '가나다' })).data).toMatchObject({ count: 3 });
    expect((await run(textProcessTool, { operation: 'word_count', text: 'a b  c' })).data).toMatchObject({ count: 3 });
    expect((await run(textProcessTool, { operation: 'split', text: 'a,b', arg: ',' })).data).toMatchObject({ items: ['a', 'b'] });
    expect((await run(textProcessTool, { operation: 'join', text: 'a\nb', arg: '-' })).data).toMatchObject({ result: 'a-b' });
    expect((await run(textProcessTool, { operation: 'replace', text: 'a.b', arg: '.', arg2: '-' })).data).toMatchObject({ result: 'a-b' });
    expect((await run(textProcessTool, { operation: 'count', text: 'aaa', arg: 'a' })).data).toMatchObject({ count: 3 });
    expect((await run(textProcessTool, { operation: 'slugify', text: 'Hello World!', arg: '-' })).data).toMatchObject({ result: 'hello-world' });
    expect((await run(textProcessTool, { operation: 'truncate', text: 'abcdef', limit: 3 })).data).toMatchObject({ result: 'abc…' });
  });

  it('treats replacement as literal text, never a regex', async () => {
    const result = await run(textProcessTool, { operation: 'replace', text: 'a.c', arg: '.', arg2: '$&' });
    expect(result.data).toMatchObject({ result: 'a$&c' });
  });

  it('validates required arguments', async () => {
    await expect(run(textProcessTool, { operation: 'replace', text: 'x' })).rejects.toThrow(/requires/);
    await expect(run(textProcessTool, { operation: 'truncate', text: 'x', limit: -1 })).rejects.toThrow();
  });
});

describe('json_process', () => {
  it('queries, merges, flattens and picks', async () => {
    const json = JSON.stringify({ a: { b: [1, { c: 2 }] }, keep: true });
    expect((await run(jsonProcessTool, { operation: 'get', json, path: 'a.b.1.c' })).data).toMatchObject({ value: 2 });
    expect((await run(jsonProcessTool, { operation: 'keys', json })).data).toMatchObject({ keys: ['a', 'keep'] });
    const merged = await run(jsonProcessTool, { operation: 'merge', json, json2: JSON.stringify({ keep: false, new: 1 }) });
    expect(merged.data).toMatchObject({ value: { a: { b: [1, { c: 2 }] }, keep: false, new: 1 } });
    const flat = await run(jsonProcessTool, { operation: 'flatten', json });
    expect((flat.data as { value: Record<string, unknown> }).value['a.b.0']).toBe(1);
    const picked = await run(jsonProcessTool, { operation: 'pick', json, keys: ['keep'] });
    expect(picked.data).toMatchObject({ value: { keep: true } });
  });

  it('does not pollute prototypes when merging', async () => {
    await run(jsonProcessTool, { operation: 'merge', json: '{"__proto__":{"polluted":true}}', json2: '{}' });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('reports invalid JSON and missing paths', async () => {
    await expect(run(jsonProcessTool, { operation: 'validate', json: '{' })).rejects.toThrow(/not valid JSON/);
    await expect(run(jsonProcessTool, { operation: 'get', json: '{"a":1}', path: 'b' })).rejects.toThrow(/not found/);
  });
});

describe('csv_analyze', () => {
  const csv = 'name,value,group\na,10,x\nb,20,x\nc,30,y\n"d, e",40,y\n';

  it('parses quoted fields and CRLF', () => {
    const parsed = parseCsv('a,b\r\n"x,1",2\r\n');
    expect(parsed.headers).toEqual(['a', 'b']);
    expect(parsed.rows[0]).toEqual(['x,1', '2']);
  });

  it('computes real statistics', async () => {
    const result = await run(csvAnalyzeTool, { csv, operation: 'describe' });
    const summary = (result.data as { summary: Record<string, { mean?: number; sum?: number; type: string }> }).summary;
    expect(summary.value.type).toBe('number');
    expect(summary.value.sum).toBe(100);
    expect(summary.value.mean).toBe(25);
  });

  it('groups and counts', async () => {
    const grouped = await run(csvAnalyzeTool, { csv, operation: 'group_by', groupBy: 'group', valueColumn: 'value', aggregate: 'sum' });
    expect((grouped.data as { groups: Array<{ key: string; value: number }> }).groups).toEqual([
      { key: 'y', value: 70, count: 2 },
      { key: 'x', value: 30, count: 2 },
    ]);
    const unique = await run(csvAnalyzeTool, { csv, operation: 'unique', column: 'group' });
    expect((unique.data as { values: unknown[] }).values).toHaveLength(2);
  });

  it('rejects unknown columns and empty input', async () => {
    await expect(run(csvAnalyzeTool, { csv, operation: 'unique', column: 'nope' })).rejects.toThrow(/Unknown column/);
    await expect(run(csvAnalyzeTool, { csv: '', operation: 'describe' })).rejects.toThrow(/empty/);
  });
});

describe('create_chart', () => {
  it('renders escaped SVG for line, bar, area and pie', () => {
    const spec = { type: 'bar' as const, title: '<script>x</script>', categories: ['<b>', 'b'], series: [{ name: 'S', values: [1, 2] }] };
    const svg = renderChartSvg(spec);
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).not.toContain('<script>');
    for (const type of ['line', 'area', 'pie'] as const) {
      expect(renderChartSvg({ ...spec, type })).toContain('<svg');
    }
  });

  it('validates series length and saves files', async () => {
    const context = ctx();
    const workspace = context.workspace as ReturnType<typeof memoryWorkspace>;
    const result = await createChartTool.execute(
      {
        type: 'line',
        title: 'Revenue',
        categories: ['jan', 'feb'],
        series: [{ name: 'rev', values: [1, 2] }],
      } as never,
      context,
    );
    expect(result.artifact).toMatchObject({ kind: 'chart' });
    expect([...workspace.files.keys()].some((path) => path.endsWith('.svg'))).toBe(true);
    await expect(
      createChartTool.execute({ type: 'line', title: 'x', categories: ['a'], series: [{ name: 's', values: [1, 2] }] } as never, context),
    ).rejects.toThrow(/categories/);
  });
});

describe('tool registry and schemas', () => {
  it('exposes exactly the 11 required tools', () => {
    expect(TOOL_NAMES).toEqual([
      'calculator',
      'datetime',
      'text_process',
      'json_process',
      'csv_analyze',
      'workspace_list_files',
      'workspace_read_file',
      'workspace_write_file',
      'workspace_search',
      'http_request',
      'create_chart',
    ]);
    expect(ALL_TOOLS.every((tool) => tool.inputSchema && tool.outputSchema)).toBe(true);
    expect(findTool('calculator')).toBeDefined();
    expect(findTool('nope')).toBeUndefined();
  });

  it('converts every schema to a valid JSON schema object', () => {
    const schemas = openAIToolSchemas();
    expect(schemas).toHaveLength(11);
    for (const schema of schemas) {
      expect(schema.type).toBe('function');
      expect(schema.function.parameters.type).toBe('object');
      expect(Object.keys(schema.function.parameters.properties as object).length).toBeGreaterThan(0);
    }
    expect(zodToJsonSchema(calculatorTool.inputSchema)).toMatchObject({ type: 'object', required: ['expression'] });
  });

  it('normalises paths and blocks traversal', () => {
    expect(normalizePath(' a//b/./c ')).toBe('a/b/c');
    expect(() => normalizePath('../etc/passwd')).toThrow(/traversal/);
    expect(() => normalizePath('/abs')).toThrow(/Absolute/);
    expect(() => normalizePath('a\\b')).toThrow(/Backslash/);
    expect(() => normalizePath('a\u0000b')).toThrow(/invalid/);
    expect(() => normalizePath('')).toThrow(/empty/);
  });
});
