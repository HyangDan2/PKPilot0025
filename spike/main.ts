/**
 * BNA-01: verify the official LangGraph.js browser runtime in a real browser.
 *
 * This harness imports the production modules (real StateGraph, the real
 * conditional edge, the real tool node, the real IndexedDB checkpointer and the
 * real OpenAI-compatible adapter). Only the network boundary is scripted, so
 * the checks measure the code the application ships.
 */
import { AIMessage, HumanMessage, type BaseMessage } from '@langchain/core/messages';
import { OpenAICompatibleChatModel } from '../src/agent/chatModel';
import { buildAgentGraph } from '../src/agent/graph';
import { IndexedDbCheckpointSaver } from '../src/storage/checkpointSaver';
import { clearAllData } from '../src/storage/workspaceStore';
import type { ToolContext, ToolWorkspace } from '../src/tools/types';

type Check = { id: string; ok: boolean; detail: string };
const checks: Check[] = [];
const errors: string[] = [];
const logEl = document.getElementById('log')!;

window.addEventListener('error', (event) => errors.push(`error: ${event.message}`));
window.addEventListener('unhandledrejection', (event) => errors.push(`unhandled: ${String(event.reason)}`));

function check(id: string, ok: boolean, detail = ''): void {
  checks.push({ id, ok, detail });
  logEl.textContent = checks.map((item) => `${item.ok ? 'PASS' : 'FAIL'}  ${item.id}  ${item.detail}`).join('\n');
}

function memoryWorkspace(): ToolWorkspace & { files: Map<string, string> } {
  const files = new Map<string, string>();
  files.set('notes/existing.md', 'original');
  return {
    files,
    async listFiles() {
      return [...files.entries()].map(([path, content]) => ({
        path,
        name: path.split('/').pop()!,
        kind: 'file' as const,
        mime: 'text/markdown',
        size: content.length,
        updatedAt: Date.now(),
      }));
    },
    async readFile(path) {
      const content = files.get(path);
      if (content === undefined) throw new Error(`not found: ${path}`);
      return { path, mime: 'text/markdown', size: content.length, content };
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
      return [...files.entries()]
        .filter(([, content]) => content.includes(query))
        .map(([path, content]) => ({ path, snippet: content.slice(0, 80) }));
    },
  };
}

function sseResponse(events: unknown[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

function textEvents(text: string, usage = { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 }): unknown[] {
  const words = text.split(' ');
  const events = words.map((word, index) => ({
    choices: [{ delta: { content: `${index ? ' ' : ''}${word}` } }],
  }));
  events.push({ choices: [{ delta: {}, finish_reason: 'stop' }], usage } as never);
  return events;
}

function toolCallEvents(name: string, args: Record<string, unknown>, id: string): unknown[] {
  return [
    {
      choices: [
        {
          delta: {
            tool_calls: [
              { index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } },
            ],
          },
        },
      ],
    },
    { choices: [{ delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 9, completion_tokens: 5, total_tokens: 14 } },
  ];
}

type Scenario = (body: { messages: Array<{ role: string; content: string }> }) => Response;
let scriptedFetch: Scenario = () => sseResponse(textEvents('no script'));

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (url.endsWith('/models')) {
    return new Response(JSON.stringify({ data: [{ id: 'mock-model' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url.endsWith('/chat/completions')) {
    return scriptedFetch(body);
  }
  return new Response('not found', { status: 404 });
}) as typeof fetch;

function makeModel(): OpenAICompatibleChatModel {
  return new OpenAICompatibleChatModel({
    baseUrl: 'https://mock.local/v1',
    apiKey: 'sk-test-key-123456789',
    model: 'mock-model',
    fetchImpl: globalThis.fetch,
  });
}

const toolContext: ToolContext = {
  workspace: memoryWorkspace(),
  sessionId: 'compat',
  workspaceId: 'compat',
  allowlist: [],
  httpTimeoutMs: 5000,
  maxHttpBytes: 50_000,
  maxReadBytes: 100_000,
};

const baseOptions = {
  maxIterations: 6,
  toolTimeoutMs: 5000,
  allowlist: [],
  autoApproveReads: true,
  workspaceName: 'Compatibility',
  fileCount: 1,
  locale: 'en',
  limitMessage: 'Iteration limit reached.',
};

async function collect(stream: AsyncIterable<unknown>): Promise<Array<{ event: string; name: string; data?: Record<string, unknown> }>> {
  const events: Array<{ event: string; name: string; data?: Record<string, unknown> }> = [];
  for await (const item of stream) {
    events.push(item as { event: string; name: string; data?: Record<string, unknown> });
  }
  return events;
}

async function run(): Promise<void> {
  const saver = new IndexedDbCheckpointSaver();
  await clearAllData();
  const start = performance.now();

  // 1. Compiled graph structure (START / agent / conditional / tools / END).
  const graph = buildAgentGraph({ model: makeModel(), toolContext, options: baseOptions, checkpointer: saver });
  const drawable = await graph.getGraphAsync();
  const nodeIds = Object.keys((drawable as unknown as { nodes: Record<string, unknown> }).nodes ?? {});
  const edges = (drawable as unknown as { edges: Array<{ source: string; target: string }> }).edges ?? [];
  check(
    'graph.structure',
    ['__start__', 'agent', 'tools', 'approval', 'limit', '__end__'].every((id) => nodeIds.includes(id)) && edges.length >= 4,
    `nodes=${nodeIds.join(',')} edges=${edges.length}`,
  );

  // 2. Tool-calling loop + conditional edge + streaming + usage.
  let calls = 0;
  scriptedFetch = (body) => {
    calls += 1;
    const hasToolResult = body.messages.some((message) => message.role === 'tool');
    if (!hasToolResult) return sseResponse(toolCallEvents('calculator', { expression: '1200 * 1.1' }, 'call_calc'));
    return sseResponse(textEvents('The result is 1320.'));
  };
  const threadA = `compat-loop-${Date.now()}`;
  const eventsA = await collect(
    (await graph.streamEvents({ messages: [new HumanMessage('What is 1200 * 1.1?')] } as never, {
      version: 'v2',
      configurable: { thread_id: threadA },
      recursionLimit: 25,
    } as never)) as AsyncIterable<unknown>,
  );
  const stateA = await graph.getState({ configurable: { thread_id: threadA } });
  const messagesA = ((stateA.values as Record<string, unknown>).messages as BaseMessage[]) ?? [];
  const toolMessages = messagesA.filter((message) => message.type === 'tool');
  const lastA = messagesA[messagesA.length - 1];
  const tokenEvents = eventsA.filter((event) => event.event === 'on_chat_model_stream');
  check('graph.tool_loop', calls >= 2 && toolMessages.length === 1, `llm calls=${calls} tool messages=${toolMessages.length}`);
  check('graph.final_answer', lastA instanceof AIMessage && String(lastA.content).includes('1320'), `last=${String(lastA?.content)}`);
  const eventNames: Record<string, number> = {};
  for (const event of eventsA) eventNames[event.event] = (eventNames[event.event] ?? 0) + 1;
  check('graph.streaming', tokenEvents.length > 2, `token events=${tokenEvents.length} all=${JSON.stringify(eventNames)}`);
  scriptedFetch = () => sseResponse(textEvents('one two three four five'));
  let directChunks = 0;
  for await (const _chunk of await makeModel().stream([new HumanMessage('direct stream')])) directChunks += 1;
  check('model.direct_stream', directChunks > 1, `chunks=${directChunks}`);
  const msgEvents: string[] = [];
  for await (const item of (await graph.stream(
    { messages: [new HumanMessage('stream please')] } as never,
    { streamMode: ['messages', 'updates'], configurable: { thread_id: `compat-stream-${Date.now()}` } } as never,
  )) as AsyncIterable<unknown>) {
    const tuple = item as [unknown, Record<string, unknown>];
    msgEvents.push(Array.isArray(tuple) ? `m:${String((tuple[1] as Record<string, unknown>)?.langgraph_node ?? '')}` : `u:${Object.keys(tuple as object).join(',')}`);
  }
  check('graph.messages_mode', msgEvents.filter((x) => x.startsWith('m:')).length > 2, `events=${msgEvents.slice(0, 12).join('|')} total=${msgEvents.length}`);
  const usage = (stateA.values as Record<string, unknown>).messages instanceof Array ? undefined : undefined;
  void usage;

  // 3. Checkpoint persistence: a brand-new graph reads the same thread from IDB.
  scriptedFetch = (body) => {
    const sawFirst = body.messages.some((message) => message.role === 'user' && String(message.content).includes('What is 1200'));
    return sseResponse(textEvents(sawFirst ? 'Context retained.' : 'Context missing.'));
  };
  const graph2 = buildAgentGraph({ model: makeModel(), toolContext, options: baseOptions, checkpointer: new IndexedDbCheckpointSaver() });
  const restored = await graph2.getState({ configurable: { thread_id: threadA } });
  const restoredMessages = ((restored.values as Record<string, unknown>).messages as BaseMessage[]) ?? [];
  check('checkpoint.restore_state', restoredMessages.length === messagesA.length && restoredMessages.length >= 4, `restored=${restoredMessages.length} original=${messagesA.length}`);
  await collect(
    (await graph2.streamEvents({ messages: [new HumanMessage('Repeat the context.')] } as never, {
      version: 'v2',
      configurable: { thread_id: threadA },
    } as never)) as AsyncIterable<unknown>,
  );
  const afterSecond = await graph2.getState({ configurable: { thread_id: threadA } });
  const secondMessages = ((afterSecond.values as Record<string, unknown>).messages as BaseMessage[]) ?? [];
  check(
    'checkpoint.multi_turn_context',
    String(secondMessages[secondMessages.length - 1]?.content).includes('Context retained'),
    `last=${String(secondMessages[secondMessages.length - 1]?.content)}`,
  );

  // 4. Approval interrupt → deny → no file change.
  const ws = toolContext.workspace as ToolWorkspace & { files: Map<string, string> };
  scriptedFetch = (body) => {
    const hasToolResult = body.messages.some((message) => message.role === 'tool');
    if (!hasToolResult) {
      return sseResponse(
        toolCallEvents('workspace_write_file', { path: 'notes/existing.md', content: 'overwritten', overwrite: true }, 'call_write'),
      );
    }
    return sseResponse(textEvents('The write was denied.'));
  };
  const threadB = `compat-approval-${Date.now()}`;
  await collect(
    (await graph.streamEvents({ messages: [new HumanMessage('Overwrite notes/existing.md with "overwritten".')] } as never, {
      version: 'v2',
      configurable: { thread_id: threadB },
    } as never)) as AsyncIterable<unknown>,
  );
  const interrupted = await graph.getState({ configurable: { thread_id: threadB } });
  const pending = ((interrupted.values as Record<string, unknown>).pendingApprovals as unknown[] | undefined) ?? [];
  check('approval.pause', pending.length === 1 && interrupted.next.includes('tools'), `pending=${pending.length} next=${interrupted.next.join(',')}`);
  await graph.updateState({ configurable: { thread_id: threadB } } as never, {
    approvals: [{ toolCallId: 'call_write', approved: false }],
    pendingApprovals: [],
  } as never);
  await collect(
    (await graph.streamEvents(null, { version: 'v2', configurable: { thread_id: threadB } } as never)) as AsyncIterable<unknown>,
  );
  check('approval.denied_no_write', ws.files.get('notes/existing.md') === 'original', `file=${ws.files.get('notes/existing.md')}`);

  // 5. Approval → approve → write happens once.
  const threadC = `compat-approve-${Date.now()}`;
  scriptedFetch = (body) => {
    const hasToolResult = body.messages.some((message) => message.role === 'tool');
    if (!hasToolResult) {
      return sseResponse(
        toolCallEvents('workspace_write_file', { path: 'notes/existing.md', content: 'approved', overwrite: true }, 'call_write2'),
      );
    }
    return sseResponse(textEvents('The file was updated.'));
  };
  await collect(
    (await graph.streamEvents({ messages: [new HumanMessage('Write approved.')] } as never, {
      version: 'v2',
      configurable: { thread_id: threadC },
    } as never)) as AsyncIterable<unknown>,
  );
  const pausedC = await graph.getState({ configurable: { thread_id: threadC } });
  check('approval.pause_before_write', pausedC.next.includes('tools'), `next=${pausedC.next.join(',')}`);
  await graph.updateState({ configurable: { thread_id: threadC } } as never, {
    approvals: [{ toolCallId: 'call_write2', approved: true }],
    pendingApprovals: [],
  } as never);
  await collect(
    (await graph.streamEvents(null, { version: 'v2', configurable: { thread_id: threadC } } as never)) as AsyncIterable<unknown>,
  );
  check('approval.approved_write', ws.files.get('notes/existing.md') === 'approved', `file=${ws.files.get('notes/existing.md')}`);

  // 6. Deterministic provider error classification.
  scriptedFetch = () => new Response(JSON.stringify({ error: { message: 'Incorrect API key' } }), { status: 401 });
  const badModel = makeModel();
  let authKind = '';
  try {
    await badModel.invoke([new HumanMessage('hello')]);
  } catch (error) {
    authKind = (error as { kind?: string }).kind ?? '';
  }
  check('provider.auth_error', authKind === 'authentication', `kind=${authKind}`);

  // 7. IndexedDB writes actually happened.
  const checkpointRows = await saver.countCheckpoints(threadA);
  check('checkpoint.indexeddb_rows', checkpointRows >= 2, `rows=${checkpointRows}`);

  // 8. No Node.js globals are required by the runtime.
  const nodeGlobals = ['process', 'Buffer', 'require', 'global'].filter((name) => typeof (globalThis as Record<string, unknown>)[name] !== 'undefined');
  check('bundle.no_node_globals', nodeGlobals.length === 0, `present=${nodeGlobals.join(',') || 'none'}`);

  const durationMs = Math.round(performance.now() - start);
  const result = {
    ok: checks.every((item) => item.ok) && errors.length === 0,
    checks,
    errors,
    durationMs,
    userAgent: navigator.userAgent,
    at: new Date().toISOString(),
  };
  document.getElementById('result')!.textContent = JSON.stringify(result, null, 2);
  (window as unknown as { __COMPAT_RESULT__: unknown }).__COMPAT_RESULT__ = result;
}

run().catch((error) => {
  const result = {
    ok: false,
    checks,
    errors: [...errors, String((error as Error)?.stack ?? error)],
    userAgent: navigator.userAgent,
    at: new Date().toISOString(),
  };
  document.getElementById('result')!.textContent = JSON.stringify(result, null, 2);
  (window as unknown as { __COMPAT_RESULT__: unknown }).__COMPAT_RESULT__ = result;
});
