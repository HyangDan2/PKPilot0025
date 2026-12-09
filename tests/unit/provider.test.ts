import { describe, it, expect, vi, afterEach } from 'vitest';
import { HumanMessage, AIMessage, ToolMessage, SystemMessage } from '@langchain/core/messages';
import { OpenAICompatibleChatModel, SSEDecoder, toOpenAIMessages } from '../../src/agent/chatModel';
import { AgentError, classifyFetchFailure, classifyHttpError, normalizeBaseUrl, isMixedContent } from '../../src/agent/errors';
import { redact, redactValue, registerSecret, clearSecrets } from '../../src/agent/redact';
import { listModels, probeCapabilities } from '../../src/agent/provider';

afterEach(() => {
  vi.unstubAllGlobals();
  clearSecrets();
});

function fakeResponse({ status = 200, body = '', headers = {}, chunkDelay = 0 }: { status?: number; body?: string; headers?: Record<string, string>; chunkDelay?: number }) {
  const bytes = new TextEncoder().encode(body);
  const chunks: Uint8Array[] = [];
  const size = Math.max(1, Math.ceil(bytes.length / 3));
  for (let index = 0; index < bytes.length; index += size) chunks.push(bytes.slice(index, index + size));
  let index = 0;
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    body: {
      getReader: () => ({
        async read() {
          if (index >= chunks.length) return { done: true as const, value: undefined };
          if (chunkDelay) await new Promise((resolve) => setTimeout(resolve, chunkDelay));
          return { done: false as const, value: chunks[index++] };
        },
        async cancel() {},
        releaseLock() {},
      }),
    },
    async text() {
      return body;
    },
  } as unknown as Response;
}

function sse(events: unknown[]): string {
  return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n';
}

describe('SSEDecoder', () => {
  it('splits events across chunks and handles CRLF', () => {
    const decoder = new SSEDecoder();
    expect(decoder.feed('data: {"a":1}\r\n\r\ndata: {"b"')).toEqual(['{"a":1}']);
    expect(decoder.feed(':2}\n\ndata: {"c":3}\n\n')).toEqual(['{"b":2}', '{"c":3}']);
    expect(decoder.flush()).toEqual([]);
  });

  it('keeps multi-line data fields together', () => {
    const decoder = new SSEDecoder();
    expect(decoder.feed('data: line1\ndata: line2\n\n')).toEqual(['line1\nline2']);
  });
});

describe('message conversion', () => {
  it('maps system, user, assistant tool calls and tool results', () => {
    const messages = toOpenAIMessages([
      new SystemMessage('sys'),
      new HumanMessage('hi'),
      new AIMessage({ content: '', tool_calls: [{ id: 'c1', name: 'calculator', args: { expression: '1+1' }, type: 'tool_call' }] }),
      new ToolMessage({ content: '2', tool_call_id: 'c1', name: 'calculator' }),
    ]);
    expect(messages[0]).toEqual({ role: 'system', content: 'sys' });
    expect(messages[2].tool_calls?.[0].function).toEqual({ name: 'calculator', arguments: '{"expression":"1+1"}' });
    expect(messages[3]).toMatchObject({ role: 'tool', tool_call_id: 'c1', name: 'calculator' });
  });

  it('flattens content blocks', () => {
    const messages = toOpenAIMessages([new HumanMessage({ content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] } as never)]);
    expect(messages[0].content).toBe('ab');
  });
});

describe('error classification', () => {
  it('maps the eight required classes', () => {
    expect(classifyHttpError(401, '').kind).toBe('authentication');
    expect(classifyHttpError(403, '').kind).toBe('authentication');
    expect(classifyHttpError(429, '').kind).toBe('rate_limit');
    expect(classifyHttpError(504, '').kind).toBe('provider_timeout');
    expect(classifyHttpError(404, '').kind).toBe('invalid_model');
    expect(classifyHttpError(404, '', 'models').kind).toBe('network');
    expect(classifyHttpError(400, 'model does not exist').kind).toBe('invalid_model');
    expect(classifyHttpError(400, 'tools are not supported').kind).toBe('unsupported_capability');
    expect(classifyHttpError(400, 'stream is unsupported').kind).toBe('unsupported_capability');
    expect(classifyHttpError(500, '').kind).toBe('server');
  });

  it('classifies fetch failures and mixed content', () => {
    expect(classifyFetchFailure(new TypeError('Failed to fetch')).kind).toBe('cors');
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
    expect(classifyFetchFailure(abort).kind).toBe('aborted');
    vi.stubGlobal('location', { protocol: 'https:' });
    expect(isMixedContent('http://localhost:1234/v1')).toBe(true);
    expect(isMixedContent('https://api.example.com/v1')).toBe(false);
  });

  it('normalises base URLs', () => {
    expect(normalizeBaseUrl('https://api.openai.com/v1/')).toBe('https://api.openai.com/v1');
    expect(normalizeBaseUrl('https://api.openai.com/v1/chat/completions')).toBe('https://api.openai.com/v1');
    expect(() => normalizeBaseUrl('ftp://x')).toThrow(AgentError);
    expect(() => normalizeBaseUrl('')).toThrow(AgentError);
  });
});

describe('credential redaction', () => {
  it('removes registered secrets and common token formats', () => {
    registerSecret('super-secret-key');
    expect(redact('Bearer super-secret-key and sk-abcdef123456')).toBe('Bearer [REDACTED] and [REDACTED]');
    expect(redact('api_key=abcdefghijkl')).toContain('[REDACTED]');
    expect(redactValue({ apiKey: 'x', nested: { authorization: 'Bearer y', text: 'ok' } })).toEqual({
      apiKey: '[REDACTED]',
      nested: { authorization: '[REDACTED]', text: 'ok' },
    });
  });
});

describe('OpenAI-compatible adapter', () => {
  it('parses a non-streaming tool call and usage', async () => {
    const fetchImpl = async () =>
      fakeResponse({
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          choices: [{ message: { content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'calculator', arguments: '{"expression":"2+2"}' } }] }, finish_reason: 'tool_calls' }],
          usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
        }),
      });
    const model = new OpenAICompatibleChatModel({ baseUrl: 'https://mock/v1', apiKey: 'k', model: 'm', fetchImpl: fetchImpl as never });
    const result = await model.invoke([new HumanMessage('2+2')]);
    expect((result as AIMessage).tool_calls?.[0]).toMatchObject({ name: 'calculator', args: { expression: '2+2' } });
    expect((result as AIMessage).usage_metadata).toMatchObject({ input_tokens: 5, output_tokens: 3 });
  });

  it('streams text chunks and accumulates tool call deltas', async () => {
    const body = sse([
      { choices: [{ delta: { content: 'Hel' } }] },
      { choices: [{ delta: { content: 'lo' } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c9', function: { name: 'datetime', arguments: '{"operation":' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"now"}' } }] } }] },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 } },
    ]);
    const fetchImpl = async () => fakeResponse({ headers: { 'content-type': 'text/event-stream' }, body });
    const model = new OpenAICompatibleChatModel({ baseUrl: 'https://mock/v1', apiKey: 'k', model: 'm', fetchImpl: fetchImpl as never });
    const chunks: Array<{ content: unknown }> = [];
    for await (const chunk of await model.stream([new HumanMessage('date?')])) chunks.push(chunk as never);
    expect(chunks.map((chunk) => chunk.content).join('')).toBe('Hello');
    const last = chunks[chunks.length - 1] as unknown as AIMessage;
    expect(last.tool_calls?.[0]).toMatchObject({ name: 'datetime', args: { operation: 'now' } });
    expect(last.usage_metadata?.total_tokens).toBe(14);
  });

  it('reads the API key at request time', async () => {
    let key = 'first-key';
    const seen: string[] = [];
    const fetchImpl = async (_input: unknown, init?: { headers?: Record<string, string> }) => {
      seen.push(init?.headers?.Authorization ?? '');
      return fakeResponse({ headers: { 'content-type': 'application/json' }, body: JSON.stringify({ choices: [{ message: { content: 'ok' } }] }) });
    };
    const model = new OpenAICompatibleChatModel({
      baseUrl: 'https://mock/v1',
      apiKey: '',
      getApiKey: () => key,
      model: 'm',
      fetchImpl: fetchImpl as never,
    });
    await model.invoke([new HumanMessage('a')]);
    key = 'second-key';
    await model.invoke([new HumanMessage('b')]);
    expect(seen).toEqual(['Bearer first-key', 'Bearer second-key']);
  });

  it('surfaces provider errors with a kind', async () => {
    const fetchImpl = async () => fakeResponse({ status: 401, body: '{"error":{"message":"bad key"}}' });
    const model = new OpenAICompatibleChatModel({ baseUrl: 'https://mock/v1', apiKey: 'k', model: 'm', fetchImpl: fetchImpl as never });
    await expect(model.invoke([new HumanMessage('x')])).rejects.toMatchObject({ kind: 'authentication' });
  });
});

describe('provider discovery and capability probe', () => {
  it('lists models from /models', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [{ id: 'b' }, { id: 'a' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as never);
    const result = await listModels({ baseUrl: 'https://mock/v1', apiKey: 'k' });
    expect(result.models).toEqual(['a', 'b']);
  });

  it('separates streaming and tool capability', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      calls.push(body);
      if (body.stream) return fakeResponse({ headers: { 'content-type': 'text/event-stream' }, body: sse([{ choices: [{ delta: { content: 'ok' } }] }]) });
      return fakeResponse({ headers: { 'content-type': 'application/json' }, body: JSON.stringify({ choices: [{ message: { tool_calls: [{ id: 'p', type: 'function', function: { name: 'ping', arguments: '{"value":"ok"}' } }] } }] }) });
    }) as typeof fetch;
    const result = await probeCapabilities({ baseUrl: 'https://mock/v1', apiKey: 'k', modelId: 'm' }, fetchImpl);
    expect(result.streaming).toBe('supported');
    expect(result.toolCalling).toBe('supported');
    expect(calls).toHaveLength(2);
    expect(calls[1].tools).toBeDefined();
  });

  it('reports unsupported tool calling when the probe returns no tool call', async () => {
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (body.stream) return fakeResponse({ headers: { 'content-type': 'text/event-stream' }, body: sse([{ choices: [{ delta: { content: 'ok' } }] }]) });
      return fakeResponse({ headers: { 'content-type': 'application/json' }, body: JSON.stringify({ choices: [{ message: { content: 'no tools' } }] }) });
    }) as typeof fetch;
    const result = await probeCapabilities({ baseUrl: 'https://mock/v1', apiKey: 'k', modelId: 'm' }, fetchImpl);
    expect(result.toolCalling).toBe('unknown');
    expect(result.detail).toContain('no tool_calls');
  });
});
