import libraryJson from './mock/MOCK_SCENARIO_LIBRARY.json';
import type { Locale } from '../i18n';

export type MockToolStep = {
  kind: 'tool';
  name: string;
  args: unknown;
  title?: string;
};

export type MockChartStep = {
  kind: 'chart';
  from: { step: number; format: 'kv_lines' };
  type: 'bar' | 'line' | 'area' | 'pie';
  title: string;
  xLabel?: string;
  yLabel?: string;
};

export type MockFinalStep = {
  kind: 'final';
  text: string;
  includeResults?: boolean;
};

export type MockStep = MockToolStep | MockChartStep | MockFinalStep;

export type MockScenario = {
  id: string;
  key: string;
  minScore: number;
  titles: Record<Locale, string>;
  summary: string;
  tools: string[];
  keywords: string[];
  prompts: Record<Locale, string>;
  steps: MockStep[];
  stepDelayMs?: number;
  errorNote?: string;
};

export type MockScenarioLibrary = {
  version: number;
  libraryId: string;
  banner: string;
  notice: string;
  unsupported: { title: string; text: string };
  scenarios: MockScenario[];
};

export type MockResolution =
  | { kind: 'scenario'; scenario: MockScenario; score: number; matched: string[] }
  | { kind: 'unsupported'; prompt: string };

export const MOCK_LIBRARY = libraryJson as unknown as MockScenarioLibrary;
export const MOCK_SCENARIOS: MockScenario[] = MOCK_LIBRARY.scenarios;

export const MOCK_DEFAULT_STREAM_DELAY_MS = 10;
export const MOCK_DEFAULT_STEP_DELAY_MS = 120;

export function findMockScenario(id: string | undefined): MockScenario | undefined {
  if (!id) return undefined;
  return MOCK_SCENARIOS.find((scenario) => scenario.id.toLowerCase() === id.toLowerCase() || scenario.key === id);
}

/**
 * Deterministic, keyword-scored resolution. The model adapter calls this on
 * every turn; because the last human message does not change while a graph
 * turn runs, the resolved scenario is stable for the whole run.
 */
export function resolveMockScenario(prompt: string): MockResolution {
  const haystack = (prompt ?? '').toLowerCase();
  let best: { scenario: MockScenario; score: number; matched: string[] } | null = null;
  for (const scenario of MOCK_SCENARIOS) {
    const matched = scenario.keywords.filter((keyword) => haystack.includes(keyword.toLowerCase()));
    if (matched.length < (scenario.minScore ?? 1)) continue;
    if (!best || matched.length > best.score) best = { scenario, score: matched.length, matched };
  }
  if (best) return { kind: 'scenario', ...best };
  return { kind: 'unsupported', prompt: prompt ?? '' };
}

export function scenarioTitle(scenario: MockScenario, locale: Locale): string {
  return scenario.titles[locale] ?? scenario.titles.en;
}

export function scenarioPrompt(scenario: MockScenario, locale: Locale): string {
  return scenario.prompts[locale] ?? scenario.prompts.en;
}

export function scenarioListText(locale: Locale): string {
  return MOCK_SCENARIOS.map((scenario) => `- ${scenario.id} ${scenarioTitle(scenario, locale)} — “${scenarioPrompt(scenario, locale)}”`).join('\n');
}

export function unsupportedText(locale: Locale): string {
  return MOCK_LIBRARY.unsupported.text.replace('{{scenarioList}}', scenarioListText(locale));
}

export function unsupportedTitle(): string {
  return MOCK_LIBRARY.unsupported.title;
}

const TOOL_TOKEN = /\{\{tool:(-?\d+)(?:\.([a-zA-Z0-9_.]+))?\}\}/g;

function stripFileHeader(content: string): string {
  // workspace_read_file prefixes the payload with "File: <path> (<n> bytes)\n\n"
  return content.replace(/^File: [^\n]*\n\n/, '');
}

function readField(content: string, path: string): string {
  const segments = path.split('.');
  const text = content;
  if (segments[0] === 'json') segments.shift();
  try {
    let value: unknown = JSON.parse(stripFileHeader(text));
    for (const segment of segments) {
      if (value === null || value === undefined) break;
      if (Array.isArray(value)) {
        const index = Number(segment);
        value = Number.isInteger(index) ? value[index] : undefined;
      } else if (typeof value === 'object') {
        value = (value as Record<string, unknown>)[segment];
      } else {
        value = undefined;
      }
    }
    if (value === undefined) return '';
    return typeof value === 'string' ? value : JSON.stringify(value);
  } catch {
    return stripFileHeader(text);
  }
}

function renderString(value: string, toolContents: string[]): string {
  return value.replace(TOOL_TOKEN, (_match, rawIndex: string, field: string | undefined) => {
    let index = Number(rawIndex);
    if (index < 0) index = toolContents.length + index;
    const content = toolContents[index];
    if (content === undefined) return '';
    if (!field) return content;
    if (field === 'body') return stripFileHeader(content);
    return readField(content, field);
  });
}

/** Resolve `{{tool:N}}`, `{{tool:N.body}}` and `{{tool:N.json.path}}` recursively. */
export function renderTemplates(value: unknown, toolContents: string[]): unknown {
  if (typeof value === 'string') return renderString(value, toolContents);
  if (Array.isArray(value)) return value.map((item) => renderTemplates(item, toolContents));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = renderTemplates(item, toolContents);
    }
    return out;
  }
  return value;
}

/** Parse `label: value (n=count)` lines produced by csv_analyze group_by. */
export function parseGroupedLines(content: string): { categories: string[]; values: number[] } {
  const categories: string[] = [];
  const values: number[] = [];
  for (const line of stripFileHeader(content).split(/\r?\n/)) {
    const match = line.match(/^(.*?):\s*(-?[\d.]+)(?:\s*\(n=(\d+)\))?\s*$/);
    if (!match) continue;
    const value = Number(match[2]);
    if (!Number.isFinite(value)) continue;
    categories.push(match[1].trim());
    values.push(value);
  }
  return { categories, values };
}
