import { AgentError, classifyFetchFailure, classifyHttpError, isMixedContent, normalizeBaseUrl } from './errors';
import { abortError, timedSignal } from './http';

export type ProviderInput = {
  baseUrl: string;
  apiKey?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
};

export type ConnectionResult = {
  models: string[];
  latencyMs: number;
  baseUrl: string;
};

export type CapabilityResult = {
  streaming: 'supported' | 'unsupported' | 'unknown';
  toolCalling: 'supported' | 'unsupported' | 'unknown';
  latencyMs: number;
  detail?: string;
  checkedAt: number;
};

function endpoint(baseUrl: string, path: string): string {
  return `${normalizeBaseUrl(baseUrl)}${path}`;
}

function headers(apiKey?: string): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (apiKey) h.Authorization = `Bearer ${apiKey}`;
  return h;
}

function guardMixedContent(baseUrl: string): void {
  if (isMixedContent(baseUrl)) {
    throw new AgentError(
      'mixed_content',
      'This page is served over HTTPS; the configured provider URL is HTTP and will be blocked by the browser.',
    );
  }
}

export async function listModels(input: ProviderInput): Promise<ConnectionResult> {
  guardMixedContent(input.baseUrl);
  const started = performance.now();
  const timed = timedSignal(input.signal, input.timeoutMs ?? 20_000);
  try {
    const response = await fetch(endpoint(input.baseUrl, '/models'), {
      method: 'GET',
      headers: headers(input.apiKey),
      signal: timed.signal,
    });
    const text = await response.text();
    if (!response.ok) throw classifyHttpError(response.status, text, 'models');
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new AgentError('invalid_request', 'The /models response was not JSON', { detail: text.slice(0, 300) });
    }
    const models = extractModelIds(parsed);
    if (models.length === 0) {
      throw new AgentError('invalid_request', 'The /models response contained no model IDs', { detail: text.slice(0, 300) });
    }
    return { models, latencyMs: Math.round(performance.now() - started), baseUrl: normalizeBaseUrl(input.baseUrl) };
  } catch (error) {
    if (error instanceof AgentError) throw error;
    if (timed.didTimeout()) throw abortError(true);
    throw classifyFetchFailure(error);
  } finally {
    timed.cleanup();
  }
}

function extractModelIds(parsed: unknown): string[] {
  const ids = new Set<string>();
  const push = (value: unknown) => {
    if (typeof value === 'string' && value.trim()) ids.add(value.trim());
  };
  const walk = (node: unknown) => {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (typeof node === 'object') {
      const obj = node as Record<string, unknown>;
      if (typeof obj.id === 'string') push(obj.id);
      if (typeof obj.name === 'string' && !obj.id) push(obj.name);
      if (Array.isArray(obj.data)) walk(obj.data);
      if (Array.isArray(obj.models)) walk(obj.models);
    }
  };
  walk(parsed);
  return [...ids].sort((a, b) => a.localeCompare(b));
}

const PING_TOOL = [
  {
    type: 'function' as const,
    function: {
      name: 'ping',
      description: 'Return the provided value. Use this tool whenever asked to ping.',
      parameters: {
        type: 'object',
        properties: { value: { type: 'string', description: 'The value to echo.' } },
        required: ['value'],
        additionalProperties: false,
      },
    },
  },
];

/**
 * Readiness probe. Model registration is deliberately separate: a successful
 * /models call says nothing about streaming or tool calling, so those are
 * exercised with real requests before the UI marks a model ready.
 */
export async function probeCapabilities(
  input: ProviderInput & { modelId: string },
  fetchImpl: typeof fetch = fetch,
): Promise<CapabilityResult> {
  guardMixedContent(input.baseUrl);
  const started = performance.now();
  const result: CapabilityResult = {
    streaming: 'unknown',
    toolCalling: 'unknown',
    latencyMs: 0,
    checkedAt: Date.now(),
  };
  const details: string[] = [];

  // 1) Streaming probe
  try {
    const timed = timedSignal(input.signal, input.timeoutMs ?? 30_000);
    try {
      const response = await fetchImpl(endpoint(input.baseUrl, '/chat/completions'), {
        method: 'POST',
        headers: headers(input.apiKey),
        signal: timed.signal,
        body: JSON.stringify({
          model: input.modelId,
          messages: [{ role: 'user', content: 'Reply with the single word: ok' }],
          stream: true,
          max_tokens: 8,
        }),
      });
      if (!response.ok) {
        const text = await response.text();
        const err = classifyHttpError(response.status, text);
        if (err.kind === 'unsupported_capability') result.streaming = 'unsupported';
        details.push(`stream: ${err.kind}`);
      } else if (response.body) {
        const reader = response.body.getReader();
        const { value } = await reader.read();
        await reader.cancel().catch(() => undefined);
        if (value && value.length > 0) result.streaming = 'supported';
      }
    } finally {
      timed.cleanup();
    }
  } catch (error) {
    if (error instanceof AgentError) details.push(`stream: ${error.kind}`);
    else details.push(`stream: ${classifyFetchFailure(error).kind}`);
  }

  // 2) Tool-calling probe
  try {
    const timed = timedSignal(input.signal, input.timeoutMs ?? 30_000);
    try {
      const response = await fetchImpl(endpoint(input.baseUrl, '/chat/completions'), {
        method: 'POST',
        headers: headers(input.apiKey),
        signal: timed.signal,
        body: JSON.stringify({
          model: input.modelId,
          messages: [{ role: 'user', content: 'Ping with the value "ok".' }],
          tools: PING_TOOL,
          tool_choice: 'auto',
          max_tokens: 64,
          stream: false,
        }),
      });
      const text = await response.text();
      if (!response.ok) {
        const err = classifyHttpError(response.status, text);
        if (err.kind === 'unsupported_capability') result.toolCalling = 'unsupported';
        details.push(`tools: ${err.kind}`);
      } else {
        try {
          const parsed = JSON.parse(text) as {
            choices?: Array<{ message?: { tool_calls?: unknown[] } }>;
          };
          const calls = parsed.choices?.[0]?.message?.tool_calls;
          if (Array.isArray(calls) && calls.length > 0) result.toolCalling = 'supported';
          else details.push('tools: no tool_calls returned by the probe');
        } catch {
          details.push('tools: response was not JSON');
        }
      }
    } finally {
      timed.cleanup();
    }
  } catch (error) {
    if (error instanceof AgentError) details.push(`tools: ${error.kind}`);
    else details.push(`tools: ${classifyFetchFailure(error).kind}`);
  }

  result.latencyMs = Math.round(performance.now() - started);
  if (details.length) result.detail = details.join('; ');
  return result;
}
