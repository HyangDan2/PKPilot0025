import { z } from 'zod';
import type { ToolDefinition } from './types';

const UNITS = ['seconds', 'minutes', 'hours', 'days', 'weeks', 'months', 'years'] as const;
type Unit = (typeof UNITS)[number];

function parseDate(value: string | undefined): Date {
  if (!value) return new Date();
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) fail(`Could not parse date: ${value}`);
  return date;
}

function fail(message: string): never {
  throw new Error(message);
}

function tzParts(date: Date, timeZone?: string) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    weekday: 'long',
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour') === '24' ? '00' : get('hour'),
    minute: get('minute'),
    second: get('second'),
    weekday: get('weekday'),
  };
}

function formatLocal(date: Date, timeZone?: string): string {
  const p = tzParts(date, timeZone);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

function addUnits(date: Date, amount: number, unit: Unit): Date {
  const next = new Date(date.getTime());
  switch (unit) {
    case 'seconds':
      next.setUTCSeconds(next.getUTCSeconds() + amount);
      break;
    case 'minutes':
      next.setUTCMinutes(next.getUTCMinutes() + amount);
      break;
    case 'hours':
      next.setUTCHours(next.getUTCHours() + amount);
      break;
    case 'days':
      next.setUTCDate(next.getUTCDate() + amount);
      break;
    case 'weeks':
      next.setUTCDate(next.getUTCDate() + amount * 7);
      break;
    case 'months':
      next.setUTCMonth(next.getUTCMonth() + amount);
      break;
    case 'years':
      next.setUTCFullYear(next.getUTCFullYear() + amount);
      break;
  }
  return next;
}

function diffUnits(from: Date, to: Date, unit: Unit): number {
  const ms = to.getTime() - from.getTime();
  switch (unit) {
    case 'seconds':
      return Math.trunc(ms / 1000);
    case 'minutes':
      return Math.trunc(ms / 60_000);
    case 'hours':
      return Math.trunc(ms / 3_600_000);
    case 'days':
      return Math.trunc(ms / 86_400_000);
    case 'weeks':
      return Math.trunc(ms / (86_400_000 * 7));
    case 'months': {
      const months =
        (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
      return months;
    }
    case 'years':
      return to.getUTCFullYear() - from.getUTCFullYear();
  }
}

const inputSchema = z.object({
  operation: z.enum(['now', 'add', 'diff', 'format']).describe('now: current time; add: date + amount unit; diff: to - from in unit; format: display an ISO date.'),
  date: z.string().optional().describe('ISO 8601 date/time. Defaults to now.'),
  to: z.string().optional().describe('End date for diff.'),
  amount: z.number().optional().describe('Amount for add (may be negative).'),
  unit: z.enum(UNITS).optional().describe('Unit for add/diff.'),
  timeZone: z.string().optional().describe('IANA time zone, e.g. Asia/Seoul.'),
});

const outputSchema = z.object({
  operation: z.string(),
  iso: z.string(),
  local: z.string(),
  unix: z.number(),
  weekday: z.string().optional(),
  timeZone: z.string(),
  fromIso: z.string().optional(),
  toIso: z.string().optional(),
  difference: z.number().optional(),
  unit: z.string().optional(),
});

export const datetimeTool: ToolDefinition<z.infer<typeof inputSchema>, z.infer<typeof outputSchema>> = {
  name: 'datetime',
  title: 'Date & time',
  description: 'Read, add to, difference and format dates. Arithmetic is done in UTC; `local` is rendered in the requested IANA time zone.',
  inputSchema,
  outputSchema,
  permission: 'read',
  async execute(args) {
    const timeZone = args.timeZone ?? 'UTC';
    try {
      new Intl.DateTimeFormat('en', { timeZone });
    } catch {
      throw new Error(`Unknown time zone: ${timeZone}`);
    }
    if (args.operation === 'now' || args.operation === 'format') {
      const date = parseDate(args.date);
      const parts = tzParts(date, timeZone);
      return {
        content: `${args.operation === 'now' ? 'Now' : 'Date'}: ${formatLocal(date, timeZone)} ${timeZone} (${parts.weekday}); ISO ${date.toISOString()}`,
        data: {
          operation: args.operation,
          iso: date.toISOString(),
          local: formatLocal(date, timeZone),
          unix: Math.floor(date.getTime() / 1000),
          weekday: parts.weekday,
          timeZone,
        },
      };
    }
    if (args.operation === 'add') {
      if (args.amount === undefined) throw new Error('add requires `amount`');
      const unit = args.unit ?? 'days';
      const date = parseDate(args.date);
      const next = addUnits(date, args.amount, unit);
      if (Number.isNaN(next.getTime())) throw new Error('Resulting date is invalid');
      return {
        content: `${date.toISOString()} + ${args.amount} ${unit} = ${next.toISOString()} (${formatLocal(next, timeZone)} ${timeZone})`,
        data: {
          operation: 'add',
          iso: next.toISOString(),
          local: formatLocal(next, timeZone),
          unix: Math.floor(next.getTime() / 1000),
          weekday: tzParts(next, timeZone).weekday,
          timeZone,
          unit,
        },
      };
    }
    if (!args.to) throw new Error('diff requires `to`');
    const from = parseDate(args.date);
    const to = parseDate(args.to);
    const unit = args.unit ?? 'days';
    const difference = diffUnits(from, to, unit);
    return {
      content: `Difference: ${difference} ${unit} (from ${from.toISOString()} to ${to.toISOString()})`,
      data: {
        operation: 'diff',
        iso: to.toISOString(),
        local: formatLocal(to, timeZone),
        unix: Math.floor(to.getTime() / 1000),
        timeZone,
        fromIso: from.toISOString(),
        toIso: to.toISOString(),
        difference,
        unit,
      },
    };
  },
};
