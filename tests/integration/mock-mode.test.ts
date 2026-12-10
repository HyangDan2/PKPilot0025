import { describe, it, expect, vi } from 'vitest';
import { MemorySaver } from '@langchain/langgraph';
import { HumanMessage, type BaseMessage } from '@langchain/core/messages';
import { buildAgentGraph, type RuntimeOptions } from '../../src/agent/graph';
import { MockLLMAdapter } from '../../src/agent/mockModel';
import { MOCK_LIBRARY, MOCK_SCENARIOS, resolveMockScenario } from '../../src/agent/mockScenarios';
import { createToolWorkspace } from '../../src/app/toolWorkspace';
import { createWorkspace, listEntries, readFileText } from '../../src/storage/workspaceStore';
import { DEMO_FILES } from '../../src/app/demoWorkspace';
import type { ToolContext } from '../../src/tools/types';
import type { MockResolutionInfo } from '../../src/agent/mockModel';
import { AgentRuntime } from '../../src/runtime/controller';

const options: RuntimeOptions = {
  maxIterations: 6,
  toolTimeoutMs: 10_000,
  allowlist: [],
  autoApproveReads: true,
  workspaceName: 'Demo',
  fileCount: DEMO_FILES.length,
  locale: 'en',
  limitMessage: 'Iteration limit reached.',
};

async function setup(overrides: Partial<RuntimeOptions> = {}) {
  const workspace = await createWorkspace('mock-test');
  for (const file of DEMO_FILES) {
    const { writeFile } = await import('../../src/storage/workspaceStore');
    await writeFile(workspace.id, file.path, file.content, { mime: file.mime, overwrite: true });
  }
  const resolutions: MockResolutionInfo[] = [];
  const model = new MockLLMAdapter({
    locale: 'en',
    stepDelayMs: 0,
    streamDelayMs: 0,
    onResolution: (info) => resolutions.push(info),
  });
  const toolContext: ToolContext = {
    workspace: createToolWorkspace(workspace.id),
    sessionId: 's',
    workspaceId: workspace.id,
    allowlist: [],
    httpTimeoutMs: 2_000,
    maxHttpBytes: 100_000,
    maxReadBytes: 100_000,
    externalNetworkAllowed: false,
  };
  const graph = buildAgentGraph({
    model,
    toolContext,
    options: { ...options, ...overrides },
    checkpointer: new MemorySaver(),
  });
  return { graph, workspace, model, resolutions };
}

const configFor = (thread: string) => ({ configurable: { thread_id: thread } });

async function run(graph: ReturnType<typeof buildAgentGraph>, thread: string, prompt: string) {
  const events: unknown[] = [];
  const stream = await graph.streamEvents({ messages: [new HumanMessage(prompt)] } as never, {
    version: 'v2',
    ...configFor(thread),
  } as never);
  for await (const event of stream as AsyncIterable<unknown>) events.push(event);
  const state = await graph.getState(configFor(thread));
  return { events, state };
}

async function resume(graph: ReturnType<typeof buildAgentGraph>, thread: string, approvals: Array<{ toolCallId: string; approved: boolean }>) {
  await graph.updateState(configFor(thread) as never, { approvals, pendingApprovals: [] } as never);
  const stream = await graph.streamEvents(null, { version: 'v2', ...configFor(thread) } as never);
  for await (const _event of stream as AsyncIterable<unknown>) {
    // drain
  }
  return graph.getState(configFor(thread));
}

type Values = {
  messages: BaseMessage[];
  toolTrace: Array<{ name: string; ok: boolean; errorKind?: string; args: unknown }>;
  status: string;
  pendingApprovals?: unknown[];
};

describe('mock scenario library', () => {
  it('ships 12 scenarios M01–M12, each with three locales and a sample prompt', () => {
    expect(MOCK_LIBRARY.version).toBe(1);
    expect(MOCK_SCENARIOS).toHaveLength(12);
    const ids = MOCK_SCENARIOS.map((scenario) => scenario.id).sort();
    expect(ids).toEqual(['M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M07', 'M08', 'M09', 'M10', 'M11', 'M12']);
    for (const scenario of MOCK_SCENARIOS) {
      expect(scenario.titles.ko.length).toBeGreaterThan(0);
      expect(scenario.prompts.ko.length).toBeGreaterThan(0);
      expect(scenario.steps.length).toBeGreaterThan(0);
    }
  });

  it('resolves each scenario from its own sample prompt', () => {
    for (const scenario of MOCK_SCENARIOS) {
      const resolution = resolveMockScenario(scenario.prompts.en);
      expect(resolution.kind).toBe('scenario');
      if (resolution.kind === 'scenario') expect(resolution.scenario.id).toBe(scenario.id);
    }
  });

  it('does not resolve an unrelated prompt to a scenario', () => {
    const resolution = resolveMockScenario('Tell me a story about a lighthouse keeper.');
    expect(resolution.kind).toBe('unsupported');
  });
});

describe('mock mode runs the real graph and real tools', () => {
  it('M01 answers with no tool call', async () => {
    const { graph, resolutions } = await setup();
    const { state } = await run(graph, 'm01', MOCK_SCENARIOS.find((s) => s.id === 'M01')!.prompts.en);
    const values = state.values as Values;
    expect(values.toolTrace).toHaveLength(0);
    expect(values.messages.length).toBe(2);
    expect(String(values.messages[1].content)).toContain('Shared state');
    expect(resolutions[0]).toMatchObject({ scenarioId: 'M01', unsupported: false });
  });

  it('M02 executes the calculator and the answer quotes its result', async () => {
    const { graph } = await setup();
    const { state } = await run(graph, 'm02', MOCK_SCENARIOS.find((s) => s.id === 'M02')!.prompts.en);
    const values = state.values as Values;
    expect(values.toolTrace.map((entry) => entry.name)).toEqual(['calculator']);
    expect(values.toolTrace[0].ok).toBe(true);
    const answer = String(values.messages[values.messages.length - 1].content);
    expect(answer).toContain('1484');
    expect(answer).toContain('"result":1484');
  });

  it('M03 reads the demo CSV and computes real statistics', async () => {
    const { graph } = await setup();
    const { state } = await run(graph, 'm03', MOCK_SCENARIOS.find((s) => s.id === 'M03')!.prompts.en);
    const values = state.values as Values;
    expect(values.toolTrace.map((entry) => entry.name)).toEqual(['workspace_read_file', 'csv_analyze', 'csv_analyze']);
    expect(values.toolTrace.every((entry) => entry.ok)).toBe(true);
    const csvResults = values.messages.filter((message) => message.type === 'tool');
    expect(String(csvResults[1].content)).toContain('Rows: 12');
    expect(String(csvResults[2].content)).toContain('2026-12: 6288000');
  });

  it('M04 derives chart data from the real aggregate and saves an SVG', async () => {
    const { graph, workspace } = await setup();
    const { state } = await run(graph, 'm04', MOCK_SCENARIOS.find((s) => s.id === 'M04')!.prompts.en);
    const values = state.values as Values;
    expect(values.toolTrace.map((entry) => entry.name)).toEqual(['workspace_read_file', 'csv_analyze', 'create_chart']);
    const chart = values.toolTrace[2];
    expect(chart.ok).toBe(true);
    const entries = await listEntries(workspace.id, { prefix: 'charts' });
    expect(entries.some((entry) => entry.path.endsWith('.svg'))).toBe(true);
    expect(entries.some((entry) => entry.path.endsWith('.json'))).toBe(true);
  });

  it('M05 queries the config JSON with the real JSON tool', async () => {
    const { graph } = await setup();
    const { state } = await run(graph, 'm05', MOCK_SCENARIOS.find((s) => s.id === 'M05')!.prompts.en);
    const values = state.values as Values;
    expect(values.toolTrace.map((entry) => entry.name)).toEqual(['workspace_read_file', 'json_process', 'json_process']);
    const toolMessages = values.messages.filter((message) => message.type === 'tool');
    expect(String(toolMessages[1].content)).toBe('runa-demo');
    expect(String(toolMessages[2].content)).toContain('Length: 3');
  });

  it('M06 writes a summary file into the workspace', async () => {
    const { graph, workspace } = await setup();
    const { state } = await run(graph, 'm06', MOCK_SCENARIOS.find((s) => s.id === 'M06')!.prompts.en);
    const values = state.values as Values;
    expect(values.toolTrace.map((entry) => entry.name)).toEqual(['workspace_read_file', 'workspace_write_file']);
    const written = await readFileText(workspace.id, 'notes/brief-summary.md');
    expect(written.content).toContain('CE and KC');
  });

  it('M07 chains read → write → search and the search finds the new file', async () => {
    const { graph } = await setup();
    const { state } = await run(graph, 'm07', MOCK_SCENARIOS.find((s) => s.id === 'M07')!.prompts.en);
    const values = state.values as Values;
    expect(values.toolTrace.map((entry) => entry.name)).toEqual([
      'workspace_read_file',
      'workspace_write_file',
      'workspace_search',
    ]);
    const toolMessages = values.messages.filter((message) => message.type === 'tool');
    expect(String(toolMessages[2].content)).toContain('notes/summary.md');
  });

  it('M08 pauses at the approval breakpoint and only writes after approval', async () => {
    const { graph, workspace } = await setup();
    const { state } = await run(graph, 'm08', MOCK_SCENARIOS.find((s) => s.id === 'M08')!.prompts.en);
    const paused = state.values as Values;
    expect(paused.pendingApprovals).toHaveLength(1);
    const approvalId = (paused.pendingApprovals as Array<{ id: string }>)[0].id;
    const before = await readFileText(workspace.id, 'notes/policy.md');
    expect(before.content).toContain('Keep customer identifiers');

    const resumed = await resume(graph, 'm08', [{ toolCallId: approvalId, approved: true }]);
    const values = resumed.values as Values;
    expect(values.toolTrace[1].ok).toBe(true);
    const after = await readFileText(workspace.id, 'notes/policy.md');
    expect(after.content).toBe('Customer identifiers must never appear in exports.\n');
  });

  it('M08 with a denial leaves the file unchanged', async () => {
    const { graph, workspace } = await setup();
    const { state } = await run(graph, 'm08-deny', MOCK_SCENARIOS.find((s) => s.id === 'M08')!.prompts.en);
    const approvalId = ((state.values as Values).pendingApprovals as Array<{ id: string }>)[0].id;
    const resumed = await resume(graph, 'm08-deny', [{ toolCallId: approvalId, approved: false }]);
    const values = resumed.values as Values;
    expect(values.toolTrace[1].ok).toBe(false);
    expect(values.toolTrace[1].errorKind).toBe('permission_denied');
    const after = await readFileText(workspace.id, 'notes/policy.md');
    expect(after.content).toContain('Keep customer identifiers');
  });

  it('M09 blocks the external HTTP tool without any network call', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('network access is forbidden in this test');
    });
    const originalFetch = globalThis.fetch;
    (globalThis as { fetch: typeof fetch }).fetch = fetchSpy as unknown as typeof fetch;
    try {
      const { graph } = await setup();
      const { state } = await run(graph, 'm09', MOCK_SCENARIOS.find((s) => s.id === 'M09')!.prompts.en);
      const values = state.values as Values;
      expect(values.toolTrace.map((entry) => entry.name)).toEqual(['http_request']);
      expect(values.toolTrace[0].ok).toBe(false);
      expect(values.toolTrace[0].errorKind).toBe('permission_denied');
      expect(fetchSpy).not.toHaveBeenCalled();
      const answer = String(values.messages[values.messages.length - 1].content);
      expect(answer).toContain('In Mock Mode the `http_request` tool refuses');
    } finally {
      (globalThis as { fetch: typeof fetch }).fetch = originalFetch;
    }
  });

  it('M10 writes checkpoints that can restore the run', async () => {
    const { graph } = await setup();
    await run(graph, 'm10', MOCK_SCENARIOS.find((s) => s.id === 'M10')!.prompts.en);
    const state = await graph.getState(configFor('m10'));
    expect((state.values as Values).toolTrace.map((entry) => entry.name)).toEqual([
      'workspace_read_file',
      'workspace_write_file',
    ]);
    expect(state.config.configurable?.checkpoint_id).toBeTruthy();
  });

  it('M12 stops at the iteration limit and still answers every tool call', async () => {
    const { graph } = await setup({ maxIterations: 3 });
    const { state } = await run(graph, 'm12', MOCK_SCENARIOS.find((s) => s.id === 'M12')!.prompts.en);
    const values = state.values as Values;
    expect(values.status).toBe('max_iterations');
    const lastCall = values.messages.filter((message) => message.type === 'ai').at(-2) as { tool_calls?: Array<{ id: string }> };
    const answered = new Set(
      values.messages.filter((message) => message.type === 'tool').map((message) => (message as { tool_call_id?: string }).tool_call_id),
    );
    for (const call of lastCall.tool_calls ?? []) expect(answered.has(call.id)).toBe(true);
  });

  it('an unsupported prompt is guided to the library and never invents a tool result', async () => {
    const { graph } = await setup();
    const { state } = await run(graph, 'unsupported', 'Write me a haiku about the sea.');
    const values = state.values as Values;
    expect(values.toolTrace).toHaveLength(0);
    const answer = String(values.messages[values.messages.length - 1].content);
    expect(answer).toContain('not one of the 12 supported demo scenarios');
    expect(answer).toContain('M03');
  });

  it('a turn after the iteration limit still runs tools (the counter resets per turn)', async () => {
    const workspace = await createWorkspace('turn-reset');
    for (const file of DEMO_FILES) {
      const { writeFile } = await import('../../src/storage/workspaceStore');
      await writeFile(workspace.id, file.path, file.content, { mime: file.mime, overwrite: true });
    }
    const runtime = new AgentRuntime({
      mode: 'mock',
      threadId: 'turn-reset-thread',
      deps: {
        model: new MockLLMAdapter({ locale: 'en', stepDelayMs: 0, streamDelayMs: 0 }),
        checkpointer: new MemorySaver(),
        toolContext: {
          workspace: createToolWorkspace(workspace.id),
          sessionId: 's',
          workspaceId: workspace.id,
          allowlist: [],
          httpTimeoutMs: 2_000,
          maxHttpBytes: 50_000,
          maxReadBytes: 50_000,
          externalNetworkAllowed: false,
        },
        options: { ...options, maxIterations: 3 },
      },
    });
    await runtime.send(MOCK_SCENARIOS.find((s) => s.id === 'M12')!.prompts.en);
    expect(runtime.getSnapshot().status).toBe('max_iterations');

    await runtime.send(MOCK_SCENARIOS.find((s) => s.id === 'M02')!.prompts.en);
    const after = runtime.getSnapshot();
    expect(after.status).toBe('completed');
    expect(after.toolTrace.map((entry) => entry.name)).toContain('calculator');
  });
});
