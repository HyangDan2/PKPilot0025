import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseLanguageModelCallOptions } from '@langchain/core/language_models/base';
import {
  AIMessage,
  AIMessageChunk,
  HumanMessage,
  SystemMessage,
  ToolMessage,
  type BaseMessage,
} from '@langchain/core/messages';
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs';
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager';
import { AgentError, classifyFetchFailure, classifyHttpError, isMixedContent, normalizeBaseUrl } from './errors';
import { abortError, timedSignal } from './http';
import { redact } from './redact';

export type OpenAIToolSchema = {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type TokenUsage = {
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
};

type OAIToolCall = {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
};

type OAIMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: OAIToolCall[];
  tool_call_id?: string;
  name?: string;
};

export type ChatModelFields = {
  baseUrl: string;
  apiKey?: string;
  getApiKey?: () => string | undefined;
  model: string;
  tools?: OpenAIToolSchema[];
  temperature?: number;
  maxTokens?: number;
  requestTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  onUsage?: (usage: TokenUsage) => void;
  extraBody?: Record<string, unknown>;
};

/** Incremental Server-Sent Events decoder (handles CRLF and split chunks). */
export class SSEDecoder {
  private buffer = '';

  feed(text: string): string[] {
    this.buffer += text;
    const events: string[] = [];
    let boundary = this.findBoundary();
    while (boundary !== -1) {
      const block = this.buffer.slice(0, boundary);
      this.buffer = this.buffer.slice(boundary).replace(/^(\r?\n){2}/, '');
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).replace(/^ /, ''))
        .join('\n');
      if (data) events.push(data);
      boundary = this.findBoundary();
    }
    return events;
  }

  flush(): string[] {
    const rest = this.buffer.trim();
    this.buffer = '';
    if (!rest) return [];
    const data = rest
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n');
    return data ? [data] : [];
  }

  private findBoundary(): number {
    const lf = this.buffer.indexOf('\n\n');
    const crlf = this.buffer.indexOf('\r\n\r\n');
    if (lf === -1) return crlf;
    if (crlf === -1) return lf;
    return Math.min(lf, crlf);
  }
}

function contentToText(content: BaseMessage['content']): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('');
  }
  return '';
}

export function toOpenAIMessages(messages: BaseMessage[]): OAIMessage[] {
  const out: OAIMessage[] = [];
  for (const message of messages) {
    if (message instanceof SystemMessage) {
      out.push({ role: 'system', content: contentToText(message.content) });
    } else if (message instanceof HumanMessage) {
      out.push({ role: 'user', content: contentToText(message.content) });
    } else if (message instanceof ToolMessage) {
      out.push({
        role: 'tool',
        content: contentToText(message.content),
        tool_call_id: message.tool_call_id,
        ...(message.name ? { name: message.name } : {}),
      });
    } else if (message instanceof AIMessage || (message as { type?: string }).type === 'ai') {
      const ai = message as AIMessage;
      const calls = (ai.tool_calls ?? []).map<OAIToolCall>((call) => ({
        id: call.id ?? `call_${Math.random().toString(36).slice(2, 10)}`,
        type: 'function',
        function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) },
      }));
      const text = contentToText(ai.content);
      out.push({
        role: 'assistant',
        content: text.length ? text : calls.length ? null : '',
        ...(calls.length ? { tool_calls: calls } : {}),
      });
    } else {
      out.push({ role: 'user', content: contentToText(message.content) });
    }
  }
  return out;
}

function mapUsage(raw: unknown): TokenUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const usage = raw as Record<string, number | undefined>;
  const input = usage.prompt_tokens ?? usage.input_tokens ?? 0;
  const output = usage.completion_tokens ?? usage.output_tokens ?? 0;
  const total = usage.total_tokens ?? input + output;
  if (!input && !output && !total) return undefined;
  return { input_tokens: input, output_tokens: output, total_tokens: total };
}

type StreamDelta = {
  content?: string;
  tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }>;
  finish_reason?: string;
};

type ChatCompletionPayload = {
  choices?: Array<{ message?: { content?: string | null; tool_calls?: OAIToolCall[] }; delta?: StreamDelta; finish_reason?: string }>;
  usage?: unknown;
  error?: { message?: string; type?: string; code?: string };
};

/**
 * Minimal OpenAI-compatible chat model for the browser.
 *
 * The official LangGraph.js runtime is used for the graph; this adapter is the
 * thin provider boundary it hands messages to. It implements only what a
 * browser needs: /chat/completions, streaming, tool calling, usage reporting
 * and typed errors. No Node.js API is touched.
 */
export class OpenAICompatibleChatModel extends BaseChatModel<BaseLanguageModelCallOptions> {
  baseUrl: string;
  apiKey: string;
  getApiKey?: () => string | undefined;
  model: string;
  tools: OpenAIToolSchema[];
  temperature: number;
  maxTokens?: number;
  requestTimeoutMs: number;
  fetchImpl: typeof fetch;
  onUsage?: (usage: TokenUsage) => void;
  extraBody: Record<string, unknown>;

  constructor(fields: ChatModelFields) {
    super({});
    this.baseUrl = normalizeBaseUrl(fields.baseUrl);
    this.apiKey = fields.apiKey ?? '';
    this.getApiKey = fields.getApiKey;
    this.model = fields.model;
    this.tools = fields.tools ?? [];
    this.temperature = fields.temperature ?? 0.2;
    this.maxTokens = fields.maxTokens;
    this.requestTimeoutMs = fields.requestTimeoutMs ?? 120_000;
    const impl = fields.fetchImpl ?? fetch;
    // Never call the native fetch as an object method: a browser throws
    // "Illegal invocation" when `this` is not the global object.
    this.fetchImpl = (input, init) => impl(input, init);
    this.onUsage = fields.onUsage;
    this.extraBody = fields.extraBody ?? {};
  }

  _llmType(): string {
    return 'openai-compatible';
  }

  private buildBody(messages: BaseMessage[], stream: boolean): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: this.model,
      messages: toOpenAIMessages(messages),
      temperature: this.temperature,
      stream,
      ...this.extraBody,
    };
    if (this.maxTokens) body.max_tokens = this.maxTokens;
    if (this.tools.length) {
      body.tools = this.tools;
      body.tool_choice = 'auto';
    }
    if (stream) body.stream_options = { include_usage: true };
    return body;
  }

  private async request(
    messages: BaseMessage[],
    stream: boolean,
    options: BaseLanguageModelCallOptions,
  ): Promise<Response> {
    if (isMixedContent(this.baseUrl)) {
      throw new AgentError(
        'mixed_content',
        'This page is HTTPS and the provider URL is HTTP; the browser blocks this request.',
      );
    }
    const budget = Math.min(this.requestTimeoutMs, options.timeout ?? this.requestTimeoutMs);
    const timed = timedSignal(options.signal ?? undefined, budget);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: stream ? 'text/event-stream' : 'application/json',
      };
      const key = this.getApiKey?.() ?? this.apiKey;
      if (key) headers.Authorization = `Bearer ${key}`;
      const doFetch = () =>
        this.fetchImpl(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          headers,
          signal: timed.signal,
          body: JSON.stringify(this.buildBody(messages, stream)),
        });
      let response = await doFetch();
      if (!response.ok) {
        let text = await response.text();
        // Some endpoints reject stream_options / temperature; retry once
        // without the optional knobs so a valid model still works.
        const lower = text.toLowerCase();
        if (response.status === 400 && (lower.includes('stream_options') || lower.includes('temperature'))) {
          const retryBody = this.buildBody(messages, stream);
          delete retryBody.stream_options;
          delete retryBody.temperature;
          response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
            method: 'POST',
            headers,
            signal: timed.signal,
            body: JSON.stringify(retryBody),
          });
          text = await response.text();
          if (response.ok) return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        throw classifyHttpError(response.status, redact(text));
      }
      return response;
    } catch (error) {
      if (error instanceof AgentError) throw error;
      if (timed.didTimeout()) throw abortError(true);
      const kind = classifyFetchFailure(error);
      if (kind.kind === 'aborted') throw abortError(false);
      throw kind;
    } finally {
      timed.cleanup();
      // The response body is consumed later; timeouts for the body are bounded
      // by the provider's own response and the run-level timeout.
    }
  }

  async _generate(
    messages: BaseMessage[],
    options: BaseLanguageModelCallOptions,
  ): Promise<ChatResult> {
    const response = await this.request(messages, false, options);
    const text = await response.text();
    let payload: ChatCompletionPayload;
    try {
      payload = JSON.parse(text) as ChatCompletionPayload;
    } catch {
      throw new AgentError('invalid_request', 'Provider returned non-JSON content', {
        detail: redact(text).slice(0, 300),
      });
    }
    if (payload.error) {
      throw new AgentError('server', payload.error.message ?? 'Provider error', { detail: redact(text).slice(0, 300) });
    }
    const choice = payload.choices?.[0];
    const rawCalls = choice?.message?.tool_calls ?? [];
    const toolCalls = rawCalls.map((call) => {
      let args: Record<string, unknown> = {};
      let parseError: string | undefined;
      try {
        args = call.function.arguments ? (JSON.parse(call.function.arguments) as Record<string, unknown>) : {};
      } catch (error) {
        parseError = (error as Error).message;
      }
      return {
        id: call.id,
        type: 'tool_call' as const,
        name: call.function.name,
        args,
        ...(parseError ? { parseError } : {}),
      };
    });
    const usage = mapUsage(payload.usage);
    if (usage) this.onUsage?.(usage);
    const message = new AIMessage({
      content: choice?.message?.content ?? '',
      tool_calls: toolCalls.filter((call) => !call.parseError).map(({ parseError: _ignored, ...call }) => call),
      invalid_tool_calls: toolCalls
        .filter((call) => call.parseError)
        .map((call) => ({ id: call.id, name: call.name, args: '', error: call.parseError })),
      usage_metadata: usage
        ? { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, total_tokens: usage.total_tokens }
        : undefined,
      response_metadata: {
        finish_reason: choice?.finish_reason,
        model: this.model,
      },
    });
    return {
      generations: [
        {
          text: typeof message.content === 'string' ? message.content : '',
          message,
        },
      ],
    };
  }

  override async *_streamResponseChunks(
    messages: BaseMessage[],
    options: BaseLanguageModelCallOptions,
    runManager?: CallbackManagerForLLMRun,
  ): AsyncGenerator<ChatGenerationChunk> {
    const response = await this.request(messages, true, options);
    const contentType = response.headers.get('content-type') ?? '';
    if (!response.body || contentType.includes('application/json')) {
      // Provider ignored stream=true (or returned an error document).
      const text = await response.text();
      let payload: ChatCompletionPayload | null = null;
      try {
        payload = JSON.parse(text) as ChatCompletionPayload;
      } catch {
        /* fall through */
      }
      const choice = payload?.choices?.[0];
      const usage = mapUsage(payload?.usage);
      if (usage) this.onUsage?.(usage);
      const content = choice?.message?.content ?? '';
      if (content) {
        await runManager?.handleLLMNewToken(content);
        yield new ChatGenerationChunk({
          text: content,
          message: new AIMessageChunk({
            content,
            usage_metadata: usage
              ? { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, total_tokens: usage.total_tokens }
              : undefined,
          }),
        });
      }
      const calls = choice?.message?.tool_calls ?? [];
      if (calls.length) {
        yield new ChatGenerationChunk({
          text: '',
          message: new AIMessageChunk({
            content: '',
            tool_calls: calls.map((call) => ({
              id: call.id,
              type: 'tool_call' as const,
              name: call.function.name,
              args: safeParse(call.function.arguments),
            })),
          }),
        });
      }
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const sse = new SSEDecoder();
    const bufferedCalls = new Map<number, { id: string; name: string; args: string }>();
    let usage: TokenUsage | undefined;
    let finishReason: string | undefined;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunkText = decoder.decode(value, { stream: true });
        for (const event of sse.feed(chunkText)) {
          if (event.trim() === '[DONE]') continue;
          let payload: ChatCompletionPayload;
          try {
            payload = JSON.parse(event) as ChatCompletionPayload;
          } catch {
            continue;
          }
          const choice = payload.choices?.[0];
          const delta = choice?.delta;
          if (delta?.content) {
            await runManager?.handleLLMNewToken(delta.content);
            yield new ChatGenerationChunk({
              text: delta.content,
              message: new AIMessageChunk({ content: delta.content }),
            });
          }
          if (choice?.finish_reason) finishReason = choice.finish_reason;
          for (const toolDelta of delta?.tool_calls ?? []) {
            const index = toolDelta.index ?? 0;
            const current = bufferedCalls.get(index) ?? { id: '', name: '', args: '' };
            if (toolDelta.id) current.id = toolDelta.id;
            if (toolDelta.function?.name) current.name += toolDelta.function.name;
            if (toolDelta.function?.arguments) current.args += toolDelta.function.arguments;
            bufferedCalls.set(index, current);
          }
          const eventUsage = mapUsage(payload.usage);
          if (eventUsage) usage = eventUsage;
        }
      }
      for (const event of sse.flush()) {
        if (event.trim() === '[DONE]') continue;
        try {
          const payload = JSON.parse(event) as ChatCompletionPayload;
          const eventUsage = mapUsage(payload.usage);
          if (eventUsage) usage = eventUsage;
        } catch {
          /* ignore trailing fragment */
        }
      }
    } finally {
      reader.releaseLock();
    }

    if (usage) this.onUsage?.(usage);
    const calls = [...bufferedCalls.entries()]
      .sort(([a], [b]) => a - b)
      .map(([index, call]) => ({
        id: call.id || `call_${index}_${Math.random().toString(36).slice(2, 8)}`,
        name: call.name,
        rawArgs: call.args,
      }))
      .filter((call) => call.name);

    if (calls.length) {
      const parsed = calls.map((call) => {
        try {
          return { valid: true as const, call: { id: call.id, type: 'tool_call' as const, name: call.name, args: safeParse(call.rawArgs) } };
        } catch {
          return { valid: false as const, call };
        }
      });
      const valid = parsed.filter((p) => p.valid).map((p) => (p as { call: { id: string; type: 'tool_call'; name: string; args: Record<string, unknown> } }).call);
      const invalid = parsed
        .filter((p) => !p.valid)
        .map((p) => ({ id: (p as { call: { id: string } }).call.id, name: (p as { call: { name: string } }).call.name, args: '', error: 'Arguments were not valid JSON' }));
      yield new ChatGenerationChunk({
        text: '',
        message: new AIMessageChunk({
          content: '',
          tool_calls: valid,
          invalid_tool_calls: invalid,
          usage_metadata: usage
            ? { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, total_tokens: usage.total_tokens }
            : undefined,
          response_metadata: { finish_reason: finishReason, model: this.model },
        }),
      });
    } else if (usage) {
      yield new ChatGenerationChunk({
        text: '',
        message: new AIMessageChunk({
          content: '',
          usage_metadata: { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens, total_tokens: usage.total_tokens },
          response_metadata: { finish_reason: finishReason, model: this.model },
        }),
      });
    }
  }
}

function safeParse(raw: string): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  const parsed = JSON.parse(raw) as unknown;
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  return { value: parsed };
}
