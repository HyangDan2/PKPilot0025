import { z } from 'zod';
import type { ToolDefinition } from './types';

const inputSchema = z.object({
  operation: z.enum(['validate', 'get', 'keys', 'values', 'merge', 'stringify', 'flatten', 'length', 'pick']).describe('JSON operation.'),
  json: z.string().describe('JSON document as text.'),
  path: z.string().optional().describe('Dot path for get, e.g. "items.0.name".'),
  json2: z.string().optional().describe('Second JSON document for merge.'),
  keys: z.array(z.string()).optional().describe('Keys to keep for pick.'),
});

const outputSchema = z.object({
  operation: z.string(),
  result: z.string(),
  value: z.unknown().optional(),
  keys: z.array(z.string()).optional(),
  count: z.number().optional(),
  valid: z.boolean().optional(),
});

function parseJson(text: string, label = 'json'): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${(error as Error).message}`);
  }
}

function getPath(root: unknown, path: string): unknown {
  if (!path) return root;
  let current = root;
  for (const part of path.split('.')) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const index = Number(part);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined;
      current = current[index];
    } else if (typeof current === 'object') {
      if (!Object.prototype.hasOwnProperty.call(current, part)) return undefined;
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

function flatten(value: unknown, prefix = '', out: Record<string, unknown> = {}): Record<string, unknown> {
  if (Array.isArray(value)) {
    value.forEach((child, index) => flatten(child, prefix ? `${prefix}.${index}` : String(index), out));
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out);
    }
  } else {
    out[prefix || '$'] = value;
  }
  return out;
}

function mergeDeep(a: unknown, b: unknown): unknown {
  if (Array.isArray(a) || Array.isArray(b)) return b;
  if (a && typeof a === 'object' && b && typeof b === 'object') {
    const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
    for (const [key, value] of Object.entries(b as Record<string, unknown>)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      out[key] = key in out ? mergeDeep(out[key], value) : value;
    }
    return out;
  }
  return b;
}

function describeValue(value: unknown): string {
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

export const jsonProcessTool: ToolDefinition<z.infer<typeof inputSchema>, z.infer<typeof outputSchema>> = {
  name: 'json_process',
  title: 'JSON processing',
  description: 'Validate, query, flatten, merge and reshape JSON documents without executing code.',
  inputSchema,
  outputSchema,
  permission: 'read',
  async execute(args) {
    const { operation } = args;
    switch (operation) {
      case 'validate': {
        const value = parseJson(args.json);
        const type = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
        return { content: `Valid JSON (${type})`, data: { operation, result: `Valid JSON (${type})`, valid: true, value: type } };
      }
      case 'get': {
        if (!args.path) throw new Error('get requires `path`');
        const value = getPath(parseJson(args.json), args.path);
        if (value === undefined) throw new Error(`Path not found: ${args.path}`);
        return { content: describeValue(value), data: { operation, result: describeValue(value), value } };
      }
      case 'keys': {
        const value = parseJson(args.json);
        if (!value || typeof value !== 'object') throw new Error('keys requires an object or array');
        const keys = Array.isArray(value) ? value.map((_, index) => String(index)) : Object.keys(value as Record<string, unknown>);
        return { content: JSON.stringify(keys), data: { operation, result: JSON.stringify(keys), keys, count: keys.length } };
      }
      case 'values': {
        const value = parseJson(args.json);
        if (!value || typeof value !== 'object') throw new Error('values requires an object or array');
        const values = Array.isArray(value) ? value : Object.values(value as Record<string, unknown>);
        return { content: JSON.stringify(values, null, 2), data: { operation, result: JSON.stringify(values), value: values, count: values.length } };
      }
      case 'merge': {
        if (args.json2 === undefined) throw new Error('merge requires `json2`');
        const merged = mergeDeep(parseJson(args.json), parseJson(args.json2, 'json2'));
        const result = JSON.stringify(merged, null, 2);
        return { content: result, data: { operation, result, value: merged } };
      }
      case 'stringify': {
        const value = parseJson(args.json);
        const result = JSON.stringify(value, null, 2);
        return { content: result, data: { operation, result, value } };
      }
      case 'flatten': {
        const flat = flatten(parseJson(args.json));
        const result = JSON.stringify(flat, null, 2);
        return { content: result, data: { operation, result, value: flat, count: Object.keys(flat).length } };
      }
      case 'length': {
        const value = parseJson(args.json);
        let count = 0;
        if (Array.isArray(value) || typeof value === 'string') count = value.length;
        else if (value && typeof value === 'object') count = Object.keys(value).length;
        return { content: `Length: ${count}`, data: { operation, result: String(count), count } };
      }
      case 'pick': {
        if (!args.keys?.length) throw new Error('pick requires `keys`');
        const value = parseJson(args.json);
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('pick requires a JSON object');
        const out: Record<string, unknown> = {};
        for (const key of args.keys) {
          if (Object.prototype.hasOwnProperty.call(value, key)) out[key] = (value as Record<string, unknown>)[key];
        }
        const result = JSON.stringify(out, null, 2);
        return { content: result, data: { operation, result, value: out, keys: Object.keys(out) } };
      }
      default:
        throw new Error(`Unknown operation: ${operation}`);
    }
  },
};
