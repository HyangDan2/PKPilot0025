import { GraphRecursionError } from '@langchain/langgraph';
import { HumanMessage, RemoveMessage, isAIMessage, isToolMessage, type BaseMessage } from '@langchain/core/messages';
import { AgentError, classifyFetchFailure, ERROR_I18N_KEY, type AgentErrorKind, type ErrorKind } from '../agent/errors';
import { buildAgentGraph, type AgentGraphDeps, type PendingApproval, type RuntimeOptions } from '../agent/graph';
import type { AgentStatus } from '../agent/state';
import type { ApprovalDecision, ToolTraceEntry } from '../agent/state';
import type { CheckpointHookEvent } from '../storage/checkpointSaver';
import { redact, redactValue } from '../agent/redact';
import type { ExecutionMode } from '../agent/executionMode';
import { DEFAULT_EXECUTION_MODE } from '../agent/executionMode';
import type { MockResolutionInfo } from '../agent/mockModel';

export type RunEventType =
  | 'user_input'
  | 'graph_start'
  | 'node_start'
  | 'node_end'
  | 'llm_request'
  | 'stream_start'
  | 'tool_call'
  | 'tool_result'
  | 'checkpoint_save'
  | 'graph_end'
  | 'graph_complete'
  | 'approval_requested'
  | 'approval_decided'
  | 'error'
  | 'cancelled';

export type RunEvent = {
  id: string;
  seq: number;
  at: number;
  type: RunEventType;
  node?: string;
  title?: string;
  detail?: string;
  toolName?: string;
  toolCallId?: string;
  ok?: boolean;
  durationMs?: number;
  errorKind?: string;
  checkpointId?: string;
  args?: unknown;
  tokens?: { input: number; output: number; total: number };
};

export type NodeState = {
  status: 'idle' | 'active' | 'completed' | 'failed';
  startedAt?: number;
  durationMs?: number;
};

export type RuntimeMetrics = {
  startedAt?: number;
  endedAt?: number;
  ttftMs?: number;
  totalMs?: number;
  llmCalls: number;
  toolCalls: number;
  iterations: number;
};

export type CheckpointInfo = {
  status: 'idle' | 'saving' | 'saved' | 'restored' | 'error';
  checkpointId?: string;
  saveMs?: number;
  restoreMs?: number;
  at?: number;
};

export type MockRuntimeInfo = {
  simulated: true;
  tokensSimulated: true;
  scenarioId?: string;
  title?: string;
  unsupported?: boolean;
  matchedKeywords: string[];
  /** Artificial delay introduced by the mock model, measured separately from real runtime time. */
  streamDelayMs: number;
};

export type RuntimeSnapshot = {
  status: AgentStatus;
  mode: ExecutionMode;
  mock: MockRuntimeInfo | null;
  currentNode?: string;
  nodes: Record<string, NodeState>;
  events: RunEvent[];
  streamingText: string;
  metrics: RuntimeMetrics;
  tokens: { input: number; output: number; total: number };
  checkpoint: CheckpointInfo;
  pendingApproval: PendingApproval[] | null;
  error: { kind: ErrorKind; message: string } | null;
  messages: BaseMessage[];
  iterations: number;
  toolTrace: ToolTraceEntry[];
  running: boolean;
  /** Turn the runtime is executing now. Past turns never block the current one. */
  turnId: number;
  /** Graph nodes the stored checkpoint would resume at (empty when the turn is finished). */
  pendingNodes: string[];
  lastRunId?: string;
};

export type GraphStructure = {
  nodes: Array<{ id: string; label: string; kind: string }>;
  edges: Array<{ source: string; target: string; conditional: boolean; label?: string }>;
};

export type AgentRuntimeCallbacks = {
  onUpdate?: (snapshot: RuntimeSnapshot) => void;
  onCheckpoint?: (event: CheckpointHookEvent) => void;
};

const EVENT_LIMIT = 400;

function emptySnapshot(mode: ExecutionMode = DEFAULT_EXECUTION_MODE): RuntimeSnapshot {
  return {
    status: 'idle',
    mode,
    mock: null,
    nodes: {},
    events: [],
    streamingText: '',
    metrics: { llmCalls: 0, toolCalls: 0, iterations: 0 },
    tokens: { input: 0, output: 0, total: 0 },
    checkpoint: { status: 'idle' },
    pendingApproval: null,
    error: null,
    messages: [],
    iterations: 0,
    toolTrace: [],
    running: false,
    turnId: 0,
    pendingNodes: [],
  };
}

function textFromChunk(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === 'object' && 'text' in part ? String((part as { text: unknown }).text) : ''))
      .join('');
  }
  return '';
}

function stateTraceMerge(existing: ToolTraceEntry[], incoming: ToolTraceEntry[]): ToolTraceEntry[] {
  const byId = new Map(existing.map((entry) => [entry.id, entry]));
  for (const entry of incoming) byId.set(entry.id, entry);
  return [...byId.values()];
}

export class AgentRuntime {
  readonly graph: ReturnType<typeof buildAgentGraph>;
  readonly options: RuntimeOptions;
  readonly threadId: string;
  readonly mode: ExecutionMode;
  private snapshot: RuntimeSnapshot = emptySnapshot();
  private callbacks: AgentRuntimeCallbacks;
  private controller: AbortController | null = null;
  private timedOut = false;
  private cancelled = false;
  private seq = 0;
  private notifyScheduled = false;
  private graphStructure: GraphStructure | null = null;

  constructor(args: {
    deps: AgentGraphDeps;
    threadId: string;
    mode?: ExecutionMode;
    callbacks?: AgentRuntimeCallbacks;
  }) {
    this.options = args.deps.options;
    this.threadId = args.threadId;
    this.mode = args.mode ?? DEFAULT_EXECUTION_MODE;
    this.callbacks = args.callbacks ?? {};
    this.snapshot = emptySnapshot(this.mode);
    this.graph = buildAgentGraph(args.deps);
  }

  /** Published by the mock adapter; ignored in Real Mode. */
  setMockResolution(info: MockResolutionInfo): void {
    if (this.mode !== 'mock') return;
    this.snapshot.mock = {
      simulated: true,
      tokensSimulated: true,
      scenarioId: info.scenarioId,
      title: info.title,
      unsupported: info.unsupported,
      matchedKeywords: info.matchedKeywords,
      streamDelayMs: this.snapshot.mock?.streamDelayMs ?? 0,
    };
    this.emit();
  }

  /** Artificial model delay since the start of the run, in milliseconds. */
  noteSimulatedDelay(durationMs: number): void {
    if (this.mode !== 'mock') return;
    this.snapshot.mock = {
      simulated: true,
      tokensSimulated: true,
      scenarioId: this.snapshot.mock?.scenarioId,
      title: this.snapshot.mock?.title,
      unsupported: this.snapshot.mock?.unsupported,
      matchedKeywords: this.snapshot.mock?.matchedKeywords ?? [],
      streamDelayMs: durationMs,
    };
    this.emit();
  }

  /** Stop an in-flight run when the runtime is replaced (mode/workspace switch). */
  dispose(): void {
    if (this.snapshot.running) this.cancel();
  }

  getSnapshot(): RuntimeSnapshot {
    return this.snapshot;
  }

  private config() {
    return {
      configurable: { thread_id: this.threadId },
      recursionLimit: Math.max(25, this.options.maxIterations * 4 + 10),
    };
  }

  private emit(): void {
    if (this.notifyScheduled) return;
    this.notifyScheduled = true;
    const deliver = () => {
      this.notifyScheduled = false;
      const snap = this.snapshot;
      this.callbacks.onUpdate?.({
        ...snap,
        mode: snap.mode,
        mock: snap.mock ? { ...snap.mock } : null,
        nodes: { ...snap.nodes },
        events: [...snap.events],
        metrics: { ...snap.metrics },
        tokens: { ...snap.tokens },
        checkpoint: { ...snap.checkpoint },
        messages: [...snap.messages],
        toolTrace: [...snap.toolTrace],
        pendingApproval: snap.pendingApproval ? [...snap.pendingApproval] : null,
      });
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(deliver);
    else setTimeout(deliver, 16);
  }

  private pushEvent(event: Omit<RunEvent, 'id' | 'seq'>): RunEvent {
    this.seq += 1;
    const full: RunEvent = { ...event, id: `ev-${this.seq}`, seq: this.seq };
    this.snapshot.events = [...this.snapshot.events, full].slice(-EVENT_LIMIT);
    return full;
  }

  private setNode(node: string, patch: Partial<NodeState>): void {
    this.snapshot.nodes = {
      ...this.snapshot.nodes,
      [node]: { ...(this.snapshot.nodes[node] ?? { status: 'idle' }), ...patch },
    };
  }

  onCheckpointEvent = (event: CheckpointHookEvent): void => {
    if (event.phase === 'put') {
      this.snapshot.checkpoint = {
        status: 'saved',
        checkpointId: event.checkpointId,
        saveMs: event.durationMs,
        at: event.at,
      };
      this.pushEvent({
        at: event.at,
        type: 'checkpoint_save',
        title: event.checkpointId,
        detail: `${event.durationMs}ms`,
        checkpointId: event.checkpointId,
      });
    } else if (event.phase === 'restore') {
      this.snapshot.checkpoint = {
        ...this.snapshot.checkpoint,
        status: 'restored',
        checkpointId: event.checkpointId ?? this.snapshot.checkpoint.checkpointId,
        restoreMs: event.durationMs,
        at: event.at,
      };
    }
    this.callbacks.onCheckpoint?.(event);
    this.emit();
  };

  async loadState(): Promise<RuntimeSnapshot> {
    try {
      const state = await this.graph.getState(this.config());
      const values = (state?.values ?? {}) as Record<string, unknown>;
      this.snapshot.messages = (values.messages as BaseMessage[] | undefined) ?? [];
      this.snapshot.iterations = (values.iterations as number | undefined) ?? 0;
      this.snapshot.toolTrace = (values.toolTrace as ToolTraceEntry[] | undefined) ?? [];
      this.snapshot.turnId = (values.turnId as number | undefined) ?? this.snapshot.turnId;
      this.snapshot.checkpoint = {
        ...this.snapshot.checkpoint,
        checkpointId: state?.config?.configurable?.checkpoint_id as string | undefined,
      };
      const pending = (values.pendingApprovals as PendingApproval[] | undefined) ?? [];
      const next = (state?.next ?? []) as string[];
      this.snapshot.pendingNodes = next;
      if (pending.length) {
        this.snapshot.pendingApproval = pending;
        this.snapshot.status = 'awaiting_approval';
      } else if (this.snapshot.status === 'awaiting_approval') {
        this.snapshot.pendingApproval = null;
      } else if (next.length && !this.snapshot.running) {
        this.snapshot.status = 'interrupted';
      }
      this.emit();
    } catch (error) {
      if (error instanceof AgentError && error.kind === 'checkpoint_corrupt') {
        this.snapshot.error = { kind: error.kind, message: error.message };
      }
    }
    return this.snapshot;
  }

  async getGraphStructure(): Promise<GraphStructure> {
    if (this.graphStructure) return this.graphStructure;
    try {
      const graph = await this.graph.getGraphAsync();
      const raw = graph as unknown as {
        nodes?: Record<string, { id?: string }>;
        edges?: Array<{ source: string; target: string; conditional?: boolean; data?: string; label?: string }>;
      };
      const nodes = Object.keys(raw.nodes ?? {}).map((id) => ({
        id,
        label: id,
        kind: id === '__start__' ? 'start' : id === '__end__' ? 'end' : id === 'approval' ? 'approval' : id === 'tools' ? 'tool' : 'llm',
      }));
      const edges = (raw.edges ?? []).map((edge) => ({
        source: edge.source,
        target: edge.target,
        conditional: Boolean(edge.conditional),
        ...(edge.label ?? edge.data ? { label: edge.label ?? edge.data } : {}),
      }));
      this.graphStructure = { nodes, edges };
    } catch {
      this.graphStructure = { nodes: [], edges: [] };
    }
    return this.graphStructure;
  }

  cancel(): void {
    this.cancelled = true;
    if (this.snapshot.running && this.snapshot.status !== 'cancelling') {
      // CANCELLING is a real state: the run is not over until the graph stream
      // has unwound and the workspace lock has been released.
      this.snapshot.status = 'cancelling';
      this.emit();
    }
    this.controller?.abort();
  }

  async send(text: string, attachmentNotes: string[] = []): Promise<void> {
    const content = attachmentNotes.length
      ? `${text}\n\n[Attached files]\n${attachmentNotes.map((note) => `- ${note}`).join('\n')}`
      : text;
    this.pushEvent({ at: Date.now(), type: 'user_input', title: text.slice(0, 160) });
    // A user message opens a new turn. Everything per-turn (iteration budget,
    // tool-call loop protection) starts from zero here, while the session
    // history in `messages` and the inspector's `toolTrace` stays intact.
    await this.beginTurn();
    await this.run({ messages: [new HumanMessage(content)] });
  }

  /**
   * Close the previous turn and open a new one. Approval resumes never call
   * this: a decision belongs to the turn that raised the breakpoint.
   */
  private async beginTurn(): Promise<void> {
    let current = 0;
    try {
      const state = await this.graph.getState(this.config());
      current = Number((state?.values as { turnId?: number } | undefined)?.turnId ?? 0);
    } catch {
      current = 0;
    }
    this.snapshot.turnId = current + 1;
    await this.graph.updateState(this.config(), {
      iterations: 0,
      turnId: current + 1,
      turnStartedAt: Date.now(),
      approvals: [],
      pendingApprovals: [],
    } as never);
  }

  async resume(decisions: ApprovalDecision[]): Promise<void> {
    this.pushEvent({
      at: Date.now(),
      type: 'approval_decided',
      detail: `${decisions.filter((d) => d.approved).length} approved / ${decisions.filter((d) => !d.approved).length} denied`,
    });
    // Write the user's decision into the checkpointed state, then resume the
    // paused graph from the breakpoint after the approval node.
    await this.graph.updateState(this.config(), { approvals: decisions, pendingApprovals: [] } as never);
    await this.run(null);
  }

  markFailed(kind: AgentErrorKind, message: string): void {
    this.snapshot.status = 'failed';
    this.snapshot.error = { kind, message };
    this.emit();
  }

  async resumeInterrupted(): Promise<void> {
    this.pushEvent({ at: Date.now(), type: 'graph_start', detail: 'resume' });
    await this.run(null);
  }

  async regenerate(): Promise<void> {
    const state = await this.graph.getState(this.config());
    const messages = ((state?.values as Record<string, unknown>)?.messages as BaseMessage[] | undefined) ?? [];
    let lastHuman = -1;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].type === 'human') {
        lastHuman = i;
        break;
      }
    }
    if (lastHuman === -1) return;
    const removals = messages.slice(lastHuman + 1).map((message) => new RemoveMessage({ id: message.id as string }));
    if (!removals.length) return;
    // Regenerating re-executes the turn, so it gets a fresh turn identity and
    // the previous attempt's tool calls cannot trip the loop guard.
    await this.beginTurn();
    await this.graph.updateState(this.config(), { messages: removals, iterations: 0 });
    await this.run(null);
  }

  private async run(input: unknown): Promise<void> {
    if (this.snapshot.running) throw new AgentError('generic', 'A run is already in progress');
    this.controller = new AbortController();
    this.timedOut = false;
    this.cancelled = false;
    const startedAt = Date.now();
    const runId = `run-${startedAt}`;
    this.snapshot = {
      ...this.snapshot,
      status: 'running',
      running: true,
      error: null,
      streamingText: '',
      currentNode: undefined,
      nodes: {},
      events: this.snapshot.events,
      metrics: { startedAt, llmCalls: 0, toolCalls: 0, iterations: 0 },
      tokens: { input: 0, output: 0, total: 0 },
      mock: this.mode === 'mock' ? { simulated: true, tokensSimulated: true, matchedKeywords: [], streamDelayMs: 0 } : null,
      pendingApproval: null,
      lastRunId: runId,
    };
    this.pushEvent({ at: startedAt, type: 'graph_start' });
    this.emit();

    const timeout = setTimeout(() => {
      this.timedOut = true;
      this.controller?.abort();
    }, Math.max(10_000, this.options.toolTimeoutMs * Math.max(2, this.options.maxIterations) + 30_000));

    try {
      const stream = await this.graph.streamEvents(input as never, {
        ...this.config(),
        version: 'v2',
        signal: this.controller.signal,
      } as never);
      let sawFirstToken = false;
      for await (const raw of stream as AsyncIterable<Record<string, unknown>>) {
        const event = raw as {
          event: string;
          name: string;
          metadata?: Record<string, unknown>;
          data?: Record<string, unknown>;
        };
        const node = event.metadata?.langgraph_node as string | undefined;
        const isNodeChain = Boolean(node) && event.name === node;
        if (event.event === 'on_chain_start' && isNodeChain && node) {
          this.setNode(node, { status: 'active', startedAt: Date.now() });
          this.snapshot.currentNode = node;
          this.snapshot.metrics.iterations = Math.max(this.snapshot.metrics.iterations, Number(event.metadata?.langgraph_step ?? 0));
          this.pushEvent({ at: Date.now(), type: 'node_start', node, title: node });
          this.emit();
        } else if (event.event === 'on_chain_end' && isNodeChain && node) {
          const started = this.snapshot.nodes[node]?.startedAt;
          const durationMs = started ? Date.now() - started : undefined;
          this.setNode(node, { status: 'completed', durationMs });
          this.pushEvent({ at: Date.now(), type: 'node_end', node, title: node, ok: true, durationMs });
          const output = event.data?.output as Record<string, unknown> | undefined;
          if (node === 'agent' && output) {
            const produced = (output.messages as Array<{ tool_calls?: Array<{ id?: string; name: string; args?: unknown }> }> | undefined) ?? [];
            for (const message of produced) {
              for (const call of message.tool_calls ?? []) {
                this.pushEvent({
                  at: Date.now(),
                  type: 'tool_call',
                  toolName: call.name,
                  toolCallId: call.id,
                  title: call.name,
                  args: call.args,
                });
              }
            }
          }
          if (node === 'tools' && output) {
            const trace = (output.toolTrace as Array<{ id: string; name: string; title: string; args: unknown; ok: boolean; durationMs: number; resultPreview: string; errorKind?: string; denied?: boolean; at: number }> | undefined) ?? [];
            const already = new Set(this.snapshot.events.filter((item) => item.type === 'tool_result').map((item) => item.toolCallId));
            for (const entry of trace) {
              if (already.has(entry.id)) continue;
              this.pushEvent({
                at: entry.at + entry.durationMs,
                type: 'tool_result',
                toolName: entry.name,
                toolCallId: entry.id,
                ok: entry.ok,
                durationMs: entry.durationMs,
                detail: entry.resultPreview,
                errorKind: entry.errorKind,
              });
            }
            this.snapshot.toolTrace = stateTraceMerge(this.snapshot.toolTrace, trace);
            this.snapshot.metrics.toolCalls = Math.max(this.snapshot.metrics.toolCalls, this.snapshot.toolTrace.length);
          }
          this.emit();
        } else if (event.event === 'on_chat_model_start') {
          this.snapshot.metrics.llmCalls += 1;
          this.pushEvent({ at: Date.now(), type: 'llm_request', node, title: (event.metadata?.ls_model_name as string) ?? '' });
          this.emit();
        } else if (event.event === 'on_chat_model_stream') {
          const chunk = event.data?.chunk as { content?: unknown } | undefined;
          const text = textFromChunk(chunk?.content);
          if (!sawFirstToken) {
            sawFirstToken = true;
            this.snapshot.metrics.ttftMs = Date.now() - startedAt;
            this.pushEvent({ at: Date.now(), type: 'stream_start', detail: `${this.snapshot.metrics.ttftMs}ms` });
          }
          if (text) {
            this.snapshot.streamingText += text;
            this.emit();
          }
        } else if (event.event === 'on_chat_model_end') {
          const output = event.data?.output as { usage_metadata?: { input_tokens?: number; output_tokens?: number; total_tokens?: number } } | undefined;
          const usage = output?.usage_metadata;
          if (usage) {
            this.snapshot.tokens = {
              input: this.snapshot.tokens.input + (usage.input_tokens ?? 0),
              output: this.snapshot.tokens.output + (usage.output_tokens ?? 0),
              total: this.snapshot.tokens.total + (usage.total_tokens ?? 0),
            };
            this.pushEvent({ at: Date.now(), type: 'llm_request', node, tokens: { ...this.snapshot.tokens } });
          }
          this.emit();
        } else if (event.event === 'on_custom_event') {
          const data = (event.data ?? {}) as Record<string, unknown>;
          if (data.type === 'tool_start') {
            this.snapshot.metrics.toolCalls = Math.max(this.snapshot.metrics.toolCalls, (this.snapshot.events.filter((item) => item.type === 'tool_call').length));
            this.pushEvent({
              at: Number(data.at ?? Date.now()),
              type: 'tool_call',
              toolName: String(data.name ?? ''),
              toolCallId: String(data.toolCallId ?? ''),
              title: String(data.title ?? data.name ?? ''),
              args: data.args,
            });
            this.emit();
          } else if (data.type === 'tool_end') {
            this.pushEvent({
              at: Number(data.at ?? Date.now()),
              type: 'tool_result',
              toolName: String(data.name ?? ''),
              toolCallId: String(data.toolCallId ?? ''),
              ok: Boolean(data.ok),
              durationMs: Number(data.durationMs ?? 0),
              detail: String(data.preview ?? ''),
              errorKind: data.errorKind ? String(data.errorKind) : undefined,
            });
            this.emit();
          }
        }
      }

      // Completion must be durable. The stream can end a tick before the final
      // checkpoint is written; reporting `completed` then would let a reload
      // restore a mid-run snapshot ("interrupted") for a finished turn.
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const snapshot = await this.graph.getState(this.config());
        if (!((snapshot?.next ?? []) as string[]).length) break;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      await this.loadState();
      const state = await this.graph.getState(this.config());
      const values = (state?.values ?? {}) as Record<string, unknown>;
      this.snapshot.messages = (values.messages as BaseMessage[] | undefined) ?? this.snapshot.messages;
      this.snapshot.iterations = (values.iterations as number | undefined) ?? this.snapshot.iterations;
      this.snapshot.toolTrace = (values.toolTrace as ToolTraceEntry[] | undefined) ?? this.snapshot.toolTrace;
      this.snapshot.metrics.iterations = this.snapshot.iterations;
      const pendingApproval = (values.pendingApprovals as PendingApproval[] | undefined) ?? [];
      const graphStatus = (values.status as AgentStatus | undefined) ?? 'completed';
      if (pendingApproval.length) {
        this.snapshot.pendingApproval = pendingApproval;
        this.snapshot.status = 'awaiting_approval';
        this.pushEvent({ at: Date.now(), type: 'approval_requested', detail: `${pendingApproval.length} tool call(s)` });
      } else if (graphStatus === 'max_iterations') {
        // The graph stopped at the limit node; the run must not be reported as
        // a clean completion.
        this.snapshot.status = 'max_iterations';
        this.snapshot.error = { kind: 'max_iterations', message: this.options.limitMessage };
        this.pushEvent({
          at: Date.now(),
          type: 'error',
          errorKind: 'max_iterations',
          title: ERROR_I18N_KEY.max_iterations,
          detail: this.options.limitMessage,
        });
      } else if (this.snapshot.status !== 'max_iterations') {
        this.snapshot.status = 'completed';
        this.pushEvent({ at: Date.now(), type: 'graph_complete' });
      }
      this.pushEvent({ at: Date.now(), type: 'graph_end', ok: true });
    } catch (error) {
      this.handleRunError(error);
    } finally {
      clearTimeout(timeout);
      this.snapshot.running = false;
      this.snapshot.metrics.endedAt = Date.now();
      this.snapshot.metrics.totalMs = Date.now() - startedAt;
      this.snapshot.streamingText = '';
      this.emit();
    }
  }

  private handleRunError(error: unknown): void {
    const activeNode = this.snapshot.currentNode;
    if (activeNode) this.setNode(activeNode, { status: 'failed', durationMs: this.snapshot.nodes[activeNode]?.startedAt ? Date.now() - this.snapshot.nodes[activeNode].startedAt! : undefined });
    if (this.timedOut || this.cancelled || (error as { name?: string })?.name === 'AbortError') {
      this.snapshot.status = 'cancelled';
      this.snapshot.error = null;
      this.pushEvent({ at: Date.now(), type: 'cancelled', detail: this.timedOut ? 'timeout' : 'user' });
      return;
    }
    if (error instanceof GraphRecursionError) {
      this.snapshot.status = 'max_iterations';
      this.snapshot.error = { kind: 'max_iterations', message: error.message };
      this.pushEvent({ at: Date.now(), type: 'error', errorKind: 'max_iterations', detail: redact(error.message) });
      return;
    }
    const agentError = error instanceof AgentError ? error : classifyFetchFailure(error);
    this.snapshot.status = 'failed';
    this.snapshot.error = { kind: agentError.kind, message: redact(agentError.message) };
    this.pushEvent({
      at: Date.now(),
      type: 'error',
      errorKind: agentError.kind,
      title: ERROR_I18N_KEY[agentError.kind] ?? 'errors.generic',
      detail: redact(agentError.detail ?? agentError.message).slice(0, 400),
    });
  }

  buildTraceExport(): Record<string, unknown> {
    const snapshot = this.snapshot;
    return redactValue({
      product: 'Rúna',
      version: '0.1.0',
      executionMode: snapshot.mode,
      ...(snapshot.mock ? { mock: { ...snapshot.mock, note: 'Model output and token counts are simulated; tools, checkpoints and events are real.' } } : {}),
      exportedAt: new Date().toISOString(),
      threadId: this.threadId,
      status: snapshot.status,
      metrics: snapshot.metrics,
      tokens: snapshot.tokens,
      checkpoint: snapshot.checkpoint,
      events: snapshot.events,
      toolTrace: snapshot.toolTrace,
      messages: snapshot.messages.map((message) => ({
        type: message.type,
        content:
          typeof message.content === 'string'
            ? redact(message.content).slice(0, 2000)
            : redact(JSON.stringify(message.content)).slice(0, 2000),
        ...(isAIMessage(message) ? { toolCalls: message.tool_calls?.map((call) => ({ name: call.name, args: call.args })) } : {}),
        ...(isToolMessage(message) ? { toolName: message.name, status: message.status } : {}),
      })),
      graph: this.graphStructure,
    }) as Record<string, unknown>;
  }
}
