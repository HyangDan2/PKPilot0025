import { z } from 'zod';
import type { ToolDefinition } from './types';

const OPERATIONS = [
  'upper',
  'lower',
  'title',
  'trim',
  'length',
  'word_count',
  'line_count',
  'split',
  'join',
  'replace',
  'substring',
  'slugify',
  'count',
  'search',
  'sort_lines',
  'unique_lines',
  'reverse',
  'truncate',
] as const;

const inputSchema = z.object({
  operation: z.enum(OPERATIONS).describe('Text operation to apply.'),
  text: z.string().describe('Input text.'),
  arg: z.string().optional().describe('Primary argument: separator for split/join, search text for replace/count/search, slug separator, etc.'),
  arg2: z.string().optional().describe('Replacement text for replace.'),
  start: z.number().int().optional().describe('Start index for substring.'),
  end: z.number().int().optional().describe('End index for substring (exclusive).'),
  limit: z.number().int().positive().optional().describe('Maximum characters for truncate.'),
});

const outputSchema = z.object({
  operation: z.string(),
  result: z.string(),
  count: z.number().optional(),
  positions: z.array(z.number()).optional(),
  items: z.array(z.string()).optional(),
});

function slugify(text: string, separator = '-'): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9가-힣ぁ-んァ-ン一-龥]+/g, separator)
    .replace(new RegExp(`${escapeRegExp(separator)}+`, 'g'), separator)
    .replace(new RegExp(`^${escapeRegExp(separator)}|${escapeRegExp(separator)}$`, 'g'), '');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const textProcessTool: ToolDefinition<z.infer<typeof inputSchema>, z.infer<typeof outputSchema>> = {
  name: 'text_process',
  title: 'Text processing',
  description:
    'Clean, measure, split, join, replace, search and reshape text. Replacement is literal (no regular expressions), so user text can never become code.',
  inputSchema,
  outputSchema,
  permission: 'read',
  async execute(args) {
    const { operation, text } = args;
    const arg = args.arg ?? '';
    switch (operation) {
      case 'upper':
      case 'lower': {
        const result = operation === 'upper' ? text.toUpperCase() : text.toLowerCase();
        return { content: result, data: { operation, result } };
      }
      case 'title': {
        const result = text.replace(/\w\S*/g, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
        return { content: result, data: { operation, result } };
      }
      case 'trim': {
        const result = text.trim();
        return { content: result, data: { operation, result } };
      }
      case 'length': {
        const count = [...text].length;
        return { content: `Characters: ${count}`, data: { operation, result: String(count), count } };
      }
      case 'word_count': {
        const words = text.trim() ? text.trim().split(/\s+/) : [];
        return { content: `Words: ${words.length}`, data: { operation, result: String(words.length), count: words.length } };
      }
      case 'line_count': {
        const lines = text ? text.split(/\r?\n/) : [];
        return { content: `Lines: ${lines.length}`, data: { operation, result: String(lines.length), count: lines.length } };
      }
      case 'split': {
        const items = arg ? text.split(arg) : text.split(/\r?\n/);
        return { content: JSON.stringify(items), data: { operation, result: items.join('\n'), items } };
      }
      case 'join': {
        if (!arg) throw new Error('join requires `arg` as the separator');
        const items = text.split(/\r?\n/);
        const result = items.join(arg);
        return { content: result, data: { operation, result, items } };
      }
      case 'replace': {
        if (!arg) throw new Error('replace requires `arg` as the search text');
        if (args.arg2 === undefined) throw new Error('replace requires `arg2` as the replacement text');
        const result = text.split(arg).join(args.arg2);
        return { content: result, data: { operation, result } };
      }
      case 'substring': {
        const start = args.start ?? 0;
        const end = args.end ?? [...text].length;
        if (start < 0 || end < start) throw new Error('Invalid substring range');
        const result = [...text].slice(start, end).join('');
        return { content: result, data: { operation, result } };
      }
      case 'slugify': {
        const result = slugify(text, arg || '-');
        return { content: result, data: { operation, result } };
      }
      case 'count': {
        if (!arg) throw new Error('count requires `arg` as the search text');
        let count = 0;
        let index = 0;
        for (;;) {
          const found = text.indexOf(arg, index);
          if (found === -1) break;
          count += 1;
          index = found + Math.max(1, arg.length);
        }
        return { content: `Count: ${count}`, data: { operation, result: String(count), count } };
      }
      case 'search': {
        if (!arg) throw new Error('search requires `arg` as the search text');
        const positions: number[] = [];
        let index = 0;
        for (;;) {
          const found = text.indexOf(arg, index);
          if (found === -1) break;
          positions.push(found);
          index = found + Math.max(1, arg.length);
          if (positions.length >= 100) break;
        }
        return { content: `Found at: ${positions.join(', ') || 'nowhere'}`, data: { operation, result: positions.join(','), positions, count: positions.length } };
      }
      case 'sort_lines': {
        const items = text.split(/\r?\n/).sort((a, b) => a.localeCompare(b));
        const result = items.join('\n');
        return { content: result, data: { operation, result, items } };
      }
      case 'unique_lines': {
        const items = [...new Set(text.split(/\r?\n/))];
        const result = items.join('\n');
        return { content: result, data: { operation, result, items, count: items.length } };
      }
      case 'reverse': {
        const result = [...text].reverse().join('');
        return { content: result, data: { operation, result } };
      }
      case 'truncate': {
        const limitValue = args.limit ?? (arg ? Number(arg) : 200);
        if (!Number.isFinite(limitValue) || limitValue <= 0) throw new Error('truncate requires a positive `limit`');
        const chars = [...text];
        const result = chars.length > limitValue ? `${chars.slice(0, limitValue).join('')}…` : text;
        return { content: result, data: { operation, result } };
      }
      default:
        throw new Error(`Unknown operation: ${operation}`);
    }
  },
};
