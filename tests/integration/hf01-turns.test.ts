import { describe, it, expect } from 'vitest';
import { MemorySaver } from '@langchain/langgraph';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseLanguageModelCallOptions } from '@langchain/core/language_models/base';
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages';
import { ChatGenerationChunk } from '@langchain/core/outputs';
import { AgentRuntime } from '../../src/runtime/controller';
import type { RuntimeOptions } from '../../src/agent/graph';
import type { ToolContext, ToolWorkspace } from '../../src/tools/types';

type Step = { content?: string; toolCalls?: Array<{ name: string; args: Record<string, unknown>; id?: string }> };

class ScriptedModel extends BaseChatModel<BaseLanguageModelCallOptions> {
  private steps: Step[];

  constructor(steps: Step[]) {
    super({});
    this.steps = [...steps];
  }

  _llmType(): string {
    return 'scripted-turns';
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
  ): AsyncGenerator<ChatGenerationChunk> {
    const step = this.next();
    if (step.content) {
      yield new ChatGenerationChunk({ text: step.content, message: new AIMessageChunk({ content: step.content }) });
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
    async readFile(path: string) {
      if (!files.has(path)) throw new Error('not found');
      return { path, mime: 'text/plain', size: files.get(path)!.length, content: files.get(path)! };
    },
    async fileExists(path: string) {
      return files.has(path);
    },
    async writeFile(path: string, content: string) {
      const created = !files.has(path);
      files.set(path, content);
      return { path, size: content.length, created };
    },
    async searchFiles(query: string) {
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

function runtimeFor(steps: Step[], opts: Partial<RuntimeOptions> = {}, files: Record<string, string> = {}) {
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
  const runtime = new AgentRuntime({
    threadId: `thread-${Math.random().toString(36).slice(2)}`,
    mode: 'mock',
    deps: {
      model: new ScriptedModel(steps),
      toolContext,
      options: { ...options, ...opts },
      checkpointer: new MemorySaver(),
    },
  });
  return { runtime, workspace };
}

describe('HF01 · turn-scoped duplicate tool guard (runtime)', () => {
  it('runs the same tool call in five consecutive turns of one session', async () => {
    const steps: Step[] = [];
    for (let turn = 0; turn < 5; turn += 1) {
      steps.push({ toolCalls: [{ name: 'calculator', args: { expression: '1+1' }, id: `c${turn}` }] });
      steps.push({ content: 'The answer is 2.' });
    }
    const { runtime } = runtimeFor(steps);
    for (let turn = 0; turn < 5; turn += 1) {
      await runtime.send(`turn ${turn}`);
      expect(runtime.getSnapshot().status).toBe('completed');
    }
    const trace = runtime.getSnapshot().toolTrace;
    expect(trace).toHaveLength(5);
    expect(trace.filter((entry) => entry.errorKind === 'loop_abuse')).toHaveLength(0);
    expect(trace.every((entry) => entry.ok)).toBe(true);
    expect(new Set(trace.map((entry) => entry.turnId)).size).toBe(5);
  });

  it('still refuses the third identical call inside one turn', async () => {
    const steps: Step[] = Array.from({ length: 4 }, (_, index) => ({
      toolCalls: [{ name: 'calculator', args: { expression: '1+1' }, id: `c${index}` }],
    }));
    const { runtime } = runtimeFor(steps, { maxIterations: 5 });
    await runtime.send('repeat');
    const trace = runtime.getSnapshot().toolTrace;
    expect(trace).toHaveLength(4);
    expect(trace[0].ok).toBe(true);
    expect(trace[1].ok).toBe(true);
    expect(trace[2].errorKind).toBe('loop_abuse');
    expect(trace[3].errorKind).toBe('loop_abuse');
  });

  it('counts a call repeated after a new turn from zero again', async () => {
    const steps: Step[] = [];
    for (let turn = 0; turn < 3; turn += 1) {
      steps.push({ toolCalls: [{ name: 'calculator', args: { expression: '1+1' }, id: `a${turn}` }] });
      steps.push({ content: 'ok' });
    }
    const { runtime } = runtimeFor(steps);
    for (let turn = 0; turn < 3; turn += 1) await runtime.send(`t${turn}`);
    expect(runtime.getSnapshot().toolTrace.map((entry) => entry.ok)).toEqual([true, true, true]);
  });

  it('keeps the turn identity across an approval resume and opens a new turn afterwards', async () => {
    const steps: Step[] = [
      { toolCalls: [{ name: 'workspace_write_file', args: { path: 'a.txt', content: 'new', overwrite: true }, id: 'w1' }] },
      { content: 'written' },
      { toolCalls: [{ name: 'calculator', args: { expression: '2+2' }, id: 'c9' }] },
      { content: 'four' },
    ];
    const { runtime, workspace } = runtimeFor(steps, {}, { 'a.txt': 'old' });
    await runtime.send('overwrite');
    expect(runtime.getSnapshot().status).toBe('awaiting_approval');
    const pausedTurn = runtime.getSnapshot().turnId;
    await runtime.resume([{ toolCallId: 'w1', approved: true }]);
    expect(workspace.files.get('a.txt')).toBe('new');
    expect(runtime.getSnapshot().turnId).toBe(pausedTurn);
    expect(runtime.getSnapshot().toolTrace.every((entry) => entry.turnId === pausedTurn)).toBe(true);
    await runtime.send('now calculate');
    expect(runtime.getSnapshot().turnId).toBe(pausedTurn + 1);
    expect(runtime.getSnapshot().toolTrace.at(-1)?.ok).toBe(true);
  });
});
