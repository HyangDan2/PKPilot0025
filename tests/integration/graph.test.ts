import { describe, it, expect } from 'vitest';
import { MemorySaver } from '@langchain/langgraph';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseLanguageModelCallOptions } from '@langchain/core/language_models/base';
import { AIMessage, AIMessageChunk, HumanMessage, ToolMessage, type BaseMessage } from '@langchain/core/messages';
import { ChatGenerationChunk } from '@langchain/core/outputs';
import { buildAgentGraph, type RuntimeOptions } from '../../src/agent/graph';
import type { ToolContext, ToolWorkspace } from '../../src/tools/types';

type Step = { content?: string; toolCalls?: Array<{ name: string; args: Record<string, unknown>; id?: string }> };

class ScriptedModel extends BaseChatModel<BaseLanguageModelCallOptions> {
  private steps: Step[];

  constructor(steps: Step[]) {
    super({});
    this.steps = [...steps];
  }

  _llmType(): string {
    return 'scripted';
  }

  private next(): Step {
    return this.steps.shift() ?? { content: 'Done.' };
  }

  async _generate(): Promise<{ generations: Array<{ text: string; message: AIMessage }> }> {
    const step = this.next();
    return {
      generations: [
        {
          text: step.content ?? '',
          message: new AIMessage({
            content: step.content ?? '',
            tool_calls: (step.toolCalls ?? []).map((call, index) => ({
              id: call.id ?? `call_${index}`,
              name: call.name,
              args: call.args,
              type: 'tool_call' as const,
            })),
          }),
        },
      ],
    };
  }

  override async *_streamResponseChunks(
    _messages: BaseMessage[],
    _options: BaseLanguageModelCallOptions,
    runManager?: { handleLLMNewToken: (token: string) => Promise<void> },
  ): AsyncGenerator<ChatGenerationChunk> {
    const step = this.next();
    if (step.content) {
      for (const word of step.content.split(/(\s+)/).filter(Boolean)) {
        await runManager?.handleLLMNewToken(word);
        yield new ChatGenerationChunk({ text: word, message: new AIMessageChunk({ content: word }) });
      }
    }
    if (step.toolCalls?.length) {
      yield new ChatGenerationChunk({
        text: '',
        message: new AIMessageChunk({
          content: '',
          tool_calls: step.toolCalls.map((call, index) => ({
            id: call.id ?? `call_${index}`,
            name: call.name,
            args: call.args,
            type: 'tool_call' as const,
          })),
          usage_metadata: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
        }),
      });
    }
  }
}

function memoryWorkspace(initial: Record<string, string> = {}): ToolWorkspace & { files: Map<string, string> } {
  const files = new Map(Object.entries(initial));
  return {
    files,
    async listFiles() {
      return [...files.entries()].map(([path, content]) => ({ path, name: path.split('/').pop()!, kind: 'file' as const, mime: 'text/plain', size: content.length, updatedAt: 1 }));
    },
    async readFile(path) {
      if (!files.has(path)) throw new Error('not found');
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

const options: RuntimeOptions = {
  maxIterations: 5,
  toolTimeoutMs: 5000,
  allowlist: [],
  autoApproveReads: true,
  workspaceName: 'Test',
  fileCount: 0,
  locale: 'en',
  limitMessage: 'Iteration limit reached.',
};

function setup(steps: Step[], opts: Partial<RuntimeOptions> = {}, files: Record<string, string> = {}) {
  const workspace = memoryWorkspace(files);
  const toolContext: ToolContext = {
    workspace,
    sessionId: 's',
    workspaceId: 'w',
    allowlist: [],
    httpTimeoutMs: 2000,
    maxHttpBytes: 100_000,
    maxReadBytes: 100_000,
  };
  const graph = buildAgentGraph({
    model: new ScriptedModel(steps),
    toolContext,
    options: { ...options, ...opts },
    checkpointer: new MemorySaver(),
  });
  return { graph, workspace, toolContext };
}

async function drain(iterable: AsyncIterable<unknown>): Promise<unknown[]> {
  const events: unknown[] = [];
  for await (const event of iterable) events.push(event);
  return events;
}

const configFor = (thread: string) => ({ configurable: { thread_id: thread } });

describe('agent graph', () => {
  it('answers without tools and ends the graph', async () => {
    const { graph } = setup([{ content: 'Hello there.' }]);
    const thread = 'g-direct';
    const events = await drain(await graph.streamEvents({ messages: [new HumanMessage('hi')] } as never, { version: 'v2', ...configFor(thread) } as never));
    const state = await graph.getState(configFor(thread));
    const messages = (state.values as { messages: BaseMessage[] }).messages;
    expect(messages).toHaveLength(2);
    expect(messages[1]).toBeInstanceOf(AIMessage);
    expect(String(messages[1].content)).toContain('Hello');
    expect((state.values as { iterations: number }).iterations).toBe(1);
    expect(events.some((event) => (event as { event: string }).event === 'on_chat_model_stream')).toBe(true);
  });

  it('executes a tool and feeds the result back to the model', async () => {
    const { graph, workspace } = setup([
      { toolCalls: [{ name: 'calculator', args: { expression: '2 + 2' }, id: 'c1' }] },
      { content: 'The answer is 4.' },
    ]);
    const thread = 'g-tool';
    await drain(await graph.streamEvents({ messages: [new HumanMessage('2+2?')] } as never, { version: 'v2', ...configFor(thread) } as never));
    const state = await graph.getState(configFor(thread));
    const messages = (state.values as { messages: BaseMessage[] }).messages;
    const toolMessage = messages.find((message) => message instanceof ToolMessage) as ToolMessage;
    expect(toolMessage.status).toBe('success');
    expect(toolMessage.content).toContain('"result":4');
    expect((state.values as { toolTrace: unknown[] }).toolTrace).toHaveLength(1);
    expect(workspace.files.size).toBe(0);
  });

  it('recovers from a tool failure instead of stopping', async () => {
    const { graph } = setup([
      { toolCalls: [{ name: 'calculator', args: { expression: '2 +' }, id: 'c1' }] },
      { content: 'That expression was invalid; try 2 + 2.' },
    ]);
    const thread = 'g-fail';
    await drain(await graph.streamEvents({ messages: [new HumanMessage('2+')] } as never, { version: 'v2', ...configFor(thread) } as never));
    const state = await graph.getState(configFor(thread));
    const messages = (state.values as { messages: BaseMessage[] }).messages;
    const toolMessage = messages.find((message) => message instanceof ToolMessage) as ToolMessage;
    expect(toolMessage.status).toBe('error');
    expect((state.values as { toolTrace: Array<{ errorKind: string }> }).toolTrace[0].errorKind).toBe('tool_failed');
    expect(String(messages[messages.length - 1].content)).toContain('invalid');
  });

  it('pauses for approval and blocks a denied overwrite', async () => {
    const { graph, workspace } = setup(
      [{ toolCalls: [{ name: 'workspace_write_file', args: { path: 'a.txt', content: 'new', overwrite: true }, id: 'w1' }] }],
      {},
      { 'a.txt': 'old' },
    );
    const thread = 'g-deny';
    await drain(await graph.streamEvents({ messages: [new HumanMessage('overwrite')] } as never, { version: 'v2', ...configFor(thread) } as never));
    const paused = await graph.getState(configFor(thread));
    expect((paused.values as { pendingApprovals: unknown[] }).pendingApprovals).toHaveLength(1);
    expect(paused.next).toContain('tools');
    await graph.updateState(configFor(thread) as never, { approvals: [{ toolCallId: 'w1', approved: false }], pendingApprovals: [] } as never);
    await drain(await graph.streamEvents(null, { version: 'v2', ...configFor(thread) } as never));
    const state = await graph.getState(configFor(thread));
    expect(workspace.files.get('a.txt')).toBe('old');
    const toolMessage = (state.values as { messages: BaseMessage[] }).messages.find((message) => message instanceof ToolMessage) as ToolMessage;
    expect(toolMessage.content).toContain('permission_denied');
  });

  it('executes an approved overwrite exactly once', async () => {
    const { graph, workspace } = setup(
      [
        { toolCalls: [{ name: 'workspace_write_file', args: { path: 'a.txt', content: 'new', overwrite: true }, id: 'w2' }] },
        { content: 'written' },
      ],
      {},
      { 'a.txt': 'old' },
    );
    const thread = 'g-approve';
    await drain(await graph.streamEvents({ messages: [new HumanMessage('overwrite')] } as never, { version: 'v2', ...configFor(thread) } as never));
    await graph.updateState(configFor(thread) as never, { approvals: [{ toolCallId: 'w2', approved: true }], pendingApprovals: [] } as never);
    await drain(await graph.streamEvents(null, { version: 'v2', ...configFor(thread) } as never));
    expect(workspace.files.get('a.txt')).toBe('new');
    const state = await graph.getState(configFor(thread));
    expect((state.values as { toolTrace: unknown[] }).toolTrace).toHaveLength(1);
  });

  it('stops at the iteration limit', async () => {
    const steps: Step[] = Array.from({ length: 10 }, (_, index) => ({
      toolCalls: [{ name: 'datetime', args: { operation: 'now' }, id: `t${index}` }],
    }));
    const { graph } = setup(steps, { maxIterations: 2 });
    const thread = 'g-limit';
    await drain(await graph.streamEvents({ messages: [new HumanMessage('loop')] } as never, { version: 'v2', ...configFor(thread) } as never));
    const state = await graph.getState(configFor(thread));
    const messages = (state.values as { messages: BaseMessage[] }).messages;
    expect(String(messages[messages.length - 1].content)).toContain('Iteration limit reached');
    expect((state.values as { status: string }).status).toBe('max_iterations');
  });

  it('refuses the same tool call three times', async () => {
    const steps: Step[] = Array.from({ length: 5 }, (_, index) => ({
      toolCalls: [{ name: 'calculator', args: { expression: '1+1' }, id: `c${index}` }],
    }));
    const { graph } = setup(steps, { maxIterations: 5 });
    const thread = 'g-loop';
    await drain(await graph.streamEvents({ messages: [new HumanMessage('repeat')] } as never, { version: 'v2', ...configFor(thread) } as never));
    const state = await graph.getState(configFor(thread));
    const trace = (state.values as { toolTrace: Array<{ errorKind?: string; ok: boolean }> }).toolTrace;
    expect(trace).toHaveLength(4);
    expect(trace[2].errorKind).toBe('loop_abuse');
    expect(trace[3].errorKind).toBe('loop_abuse');
  });

  it('returns to the agent after tool results', async () => {
    const { graph } = setup([
      { toolCalls: [{ name: 'datetime', args: { operation: 'now' }, id: 'd1' }] },
      { content: 'The time is in the tool result.' },
    ]);
    const thread = 'g-multi';
    await drain(await graph.streamEvents({ messages: [new HumanMessage('time?')] } as never, { version: 'v2', ...configFor(thread) } as never));
    const state = await graph.getState(configFor(thread));
    expect((state.values as { iterations: number }).iterations).toBe(2);
    expect(String((state.values as { messages: BaseMessage[] }).messages.at(-1)?.content)).toContain('tool result');
  });

  it('answers every tool call it drops at the iteration limit (valid history for the next turn)', async () => {
    const steps: Step[] = Array.from({ length: 10 }, (_, index) => ({
      toolCalls: [{ name: 'calculator', args: { expression: `${index}+1` }, id: `lim${index}` }],
    }));
    const { graph } = setup(steps, { maxIterations: 2 });
    const thread = 'g-limit-history';
    await drain(await graph.streamEvents({ messages: [new HumanMessage('loop')] } as never, { version: 'v2', ...configFor(thread) } as never));
    const state = await graph.getState(configFor(thread));
    const messages = (state.values as { messages: BaseMessage[] }).messages;
    const answered = new Set(
      messages.filter((message) => message.type === 'tool').map((message) => (message as { tool_call_id?: string }).tool_call_id),
    );
    for (const message of messages) {
      for (const call of (message as { tool_calls?: Array<{ id: string }> }).tool_calls ?? []) {
        expect(answered.has(call.id)).toBe(true);
      }
    }
    const skipped = messages.filter((message) => message.type === 'tool' && String(message.content).includes('iteration_limit'));
    expect(skipped.length).toBeGreaterThan(0);
  });

  it('hashes nested tool arguments stably so the loop guard cannot be bypassed by key order', async () => {
    const { argsHash } = await import('../../src/agent/graph');
    expect(argsHash('t', { a: 1, b: { c: 2, d: 3 } })).toBe(argsHash('t', { b: { d: 3, c: 2 }, a: 1 }));
    expect(argsHash('t', { a: 1 })).not.toBe(argsHash('t', { a: 2 }));
  });
});
