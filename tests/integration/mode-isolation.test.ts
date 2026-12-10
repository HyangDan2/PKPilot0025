import { describe, it, expect, vi } from 'vitest';
import { HumanMessage, type BaseMessage } from '@langchain/core/messages';
import { buildAgentGraph, type RuntimeOptions } from '../../src/agent/graph';
import { createChatModel } from '../../src/agent/modelFactory';
import { MockLLMAdapter } from '../../src/agent/mockModel';
import { OpenAICompatibleChatModel } from '../../src/agent/chatModel';
import { ALL_TOOLS } from '../../src/tools';
import { AgentState } from '../../src/agent/state';
import { IndexedDbCheckpointSaver } from '../../src/storage/checkpointSaver';
import { MOCK_SCENARIOS } from '../../src/agent/mockScenarios';
import { createToolWorkspace } from '../../src/app/toolWorkspace';
import { createWorkspace, writeFile, readFileText, createSession, listSessions, getSession } from '../../src/storage/workspaceStore';
import { DEMO_FILES, ensureDemoWorkspace, resetDemoWorkspace } from '../../src/app/demoWorkspace';
import { DEMO_ID_PREFIX, DEMO_THREAD_PREFIX, isDemoThreadId } from '../../src/agent/executionMode';
import type { ToolContext } from '../../src/tools/types';

const options: RuntimeOptions = {
  maxIterations: 4,
  toolTimeoutMs: 5_000,
  allowlist: [],
  autoApproveReads: true,
  workspaceName: 'Parity',
  fileCount: 0,
  locale: 'en',
  limitMessage: 'limit',
};

function contextFor(workspaceId: string, externalNetworkAllowed: boolean): ToolContext {
  return {
    workspace: createToolWorkspace(workspaceId),
    sessionId: 's',
    workspaceId,
    allowlist: [],
    httpTimeoutMs: 2_000,
    maxHttpBytes: 50_000,
    maxReadBytes: 50_000,
    externalNetworkAllowed,
  };
}

describe('execution parity (Real vs Mock)', () => {
  it('is the same compiled graph: same nodes, same edges, same state channels', async () => {
    const workspace = await createWorkspace('parity');
    const real = buildAgentGraph({
      model: new OpenAICompatibleChatModel({ baseUrl: 'http://127.0.0.1:9/v1', model: 'x', getApiKey: () => 'k' }),
      toolContext: contextFor(workspace.id, true),
      options,
      checkpointer: new IndexedDbCheckpointSaver(),
    });
    const mock = buildAgentGraph({
      model: createChatModel({ mode: 'mock', mock: { locale: 'en', stepDelayMs: 0, streamDelayMs: 0 } }),
      toolContext: contextFor(workspace.id, false),
      options,
      checkpointer: new IndexedDbCheckpointSaver(),
    });

    const realGraph = (await real.getGraphAsync()) as unknown as { nodes: Record<string, unknown>; edges: unknown[] };
    const mockGraph = (await mock.getGraphAsync()) as unknown as { nodes: Record<string, unknown>; edges: unknown[] };

    expect(Object.keys(mockGraph.nodes).sort()).toEqual(Object.keys(realGraph.nodes).sort());
    expect(Object.keys(realGraph.nodes).sort()).toEqual(['__end__', '__start__', 'agent', 'approval', 'limit', 'tools']);
    expect(JSON.stringify(mockGraph.edges)).toEqual(JSON.stringify(realGraph.edges));

    const channels = Object.keys((AgentState as unknown as { spec?: Record<string, unknown> }).spec ?? {}).sort();
    expect(channels).toEqual(['approvals', 'iterations', 'messages', 'pendingApprovals', 'status', 'toolTrace', 'turnId', 'turnStartedAt']);
  });

  it('uses one tool registry in both modes', () => {
    expect(ALL_TOOLS.map((tool) => tool.name).sort()).toEqual(
      [
        'calculator',
        'create_chart',
        'csv_analyze',
        'datetime',
        'http_request',
        'json_process',
        'text_process',
        'workspace_list_files',
        'workspace_read_file',
        'workspace_write_file',
        'workspace_search',
      ].sort(),
    );
    expect(ALL_TOOLS).toHaveLength(11);
  });

  it('builds the mock adapter without any provider input, and it never reads a key', () => {
    const getApiKey = vi.fn(() => 'secret-key');
    // The real branch receives a key reader; the mock branch does not receive it at all.
    const mockModel = createChatModel({ mode: 'mock', mock: { locale: 'en' } });
    expect(mockModel).toBeInstanceOf(MockLLMAdapter);
    expect((mockModel as unknown as { fetchImpl?: unknown }).fetchImpl).toBeUndefined();
    expect((mockModel as unknown as { getApiKey?: unknown }).getApiKey).toBeUndefined();
    expect(getApiKey).not.toHaveBeenCalled();

    const realModel = createChatModel({
      mode: 'real',
      real: { baseUrl: 'http://127.0.0.1:9/v1', modelId: 'm', getApiKey, tools: [] },
    });
    expect(realModel).toBeInstanceOf(OpenAICompatibleChatModel);
    expect(getApiKey).not.toHaveBeenCalled(); // lazy: read at request time
  });

  it('separates checkpoints by thread so modes and sessions cannot mix', async () => {
    const workspace = await createWorkspace('threads');
    const saver = new IndexedDbCheckpointSaver();
    const model = createChatModel({ mode: 'mock', mock: { locale: 'en' } });
    const graph = buildAgentGraph({ model, toolContext: contextFor(workspace.id, false), options, checkpointer: saver });

    const run = async (thread: string, prompt: string) => {
      const stream = await graph.streamEvents({ messages: [new HumanMessage(prompt)] } as never, {
        version: 'v2',
        configurable: { thread_id: thread },
      } as never);
      for await (const _event of stream as AsyncIterable<unknown>) {
        // drain
      }
      const state = await graph.getState({ configurable: { thread_id: thread } });
      return (state.values as { messages: BaseMessage[] }).messages;
    };

    const demoThread = `${DEMO_THREAD_PREFIX}parity_a`;
    const realThread = 'thread_parity_b';
    await run(demoThread, MOCK_SCENARIOS.find((s) => s.id === 'M01')!.prompts.en);
    await run(realThread, 'Write me a haiku about the sea.');

    expect(isDemoThreadId(demoThread)).toBe(true);
    const demoState = await graph.getState({ configurable: { thread_id: demoThread } });
    const realState = await graph.getState({ configurable: { thread_id: realThread } });
    expect(String((demoState.values as { messages: BaseMessage[] }).messages[1].content)).toContain('Shared state');
    expect(String((realState.values as { messages: BaseMessage[] }).messages[1].content)).toContain('not one of the 12');
  });
});

describe('demo workspace isolation', () => {
  it('reset deletes only demo records and re-seeds the demo workspace', async () => {
    const real = await createWorkspace('Real workspace');
    await writeFile(real.id, 'keep/this.txt', 'real content');
    const realSession = await createSession(real.id, 'Real session');

    const first = await ensureDemoWorkspace({ freshSession: true });
    await writeFile(first.workspace.id, 'scratch/demo-only.txt', 'demo scratch');

    const reset = await resetDemoWorkspace();
    expect(reset.workspace.id.startsWith(DEMO_ID_PREFIX)).toBe(true);
    expect(reset.session.threadId.startsWith(DEMO_THREAD_PREFIX)).toBe(true);
    expect(reset.session.id).not.toBe(first.session.id);

    // Real workspace untouched.
    const kept = await readFileText(real.id, 'keep/this.txt');
    expect(kept.content).toBe('real content');
    const realSessionAfter = await getSession(realSession.id);
    expect(realSessionAfter?.title).toBe('Real session');

    // Demo re-seeded, scratch file gone.
    const seeded = await readFileText(reset.workspace.id, 'data/sales-demo.csv');
    expect(seeded.content).toContain('2026-12,262');
    const sessions = await listSessions(reset.workspace.id);
    expect(sessions.some((session) => session.id === reset.session.id)).toBe(true);
    await expect(readFileText(reset.workspace.id, 'scratch/demo-only.txt')).rejects.toThrow();
  });

  it('ships the demo datasets the scenarios reference', async () => {
    const paths = DEMO_FILES.map((file) => file.path).sort();
    expect(paths).toEqual(['config/demo.json', 'data/sales-demo.csv', 'docs/demo-brief.md', 'notes/meeting-demo.txt', 'notes/policy.md']);
    const demo = await ensureDemoWorkspace();
    for (const file of DEMO_FILES) {
      const stored = await readFileText(demo.workspace.id, file.path);
      expect(stored.content.length).toBeGreaterThan(0);
    }
  });
});
