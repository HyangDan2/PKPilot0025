import {
  END,
  MemorySaver,
  START,
  StateGraph,
  type BaseCheckpointSaver,
  type LangGraphRunnableConfig,
} from '@langchain/langgraph';
import { AIMessage, HumanMessage, SystemMessage, ToolMessage, isAIMessage, type BaseMessage } from '@langchain/core/messages';
import type { AIMessageChunk } from '@langchain/core/messages';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AgentState, type AgentStateType, type PendingApprovalState, type ToolTraceEntry } from './state';
import { buildSystemPrompt } from './prompt';
import { ALL_TOOLS, findTool } from '../tools';
import { AgentError } from './errors';
import { redact } from './redact';
import { truncate, type ToolContext, type ToolDefinition } from '../tools/types';

export type RuntimeOptions = {
  maxIterations: number;
  toolTimeoutMs: number;
  allowlist: string[];
  autoApproveReads: boolean;
  workspaceName: string;
  fileCount: number;
  locale: string;
  limitMessage: string;
};

export type PendingApproval = PendingApprovalState & {
  id: string;
};

export type AgentGraphDeps = {
  model: BaseChatModel;
  toolContext: ToolContext;
  options: RuntimeOptions;
  tools?: ToolDefinition[];
  checkpointer?: BaseCheckpointSaver;
  onCheckpoint?: (event: { phase: 'save' | 'write'; checkpointId?: string }) => void;
};

function stableStringify(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? String(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`;
}

export function argsHash(name: string, args: unknown): string {
  const stable = (() => {
    try {
      // Nested keys are sorted too: sorting only the top level let a model
      // bypass the loop-abuse guard by reordering an inner object.
      return stableStringify(args);
    } catch {
      return String(args);
    }
  })();
  return `${name}:${stable}`;
}

function lastMessage(state: AgentStateType): BaseMessage | undefined {
  return state.messages[state.messages.length - 1];
}

/**
 * Turn identity for the current node. The runtime numbers turns explicitly
 * (and keeps that number across an approval resume); a graph driven without
 * the runtime derives the same number from the conversation itself.
 */
function turnIdentity(state: AgentStateType): number {
  if ((state.turnId ?? 0) > 0) return state.turnId;
  return state.messages.reduce((count, message) => (message.type === 'human' ? count + 1 : count), 0);
}

function lastAiMessage(state: AgentStateType): AIMessage | undefined {
  const message = lastMessage(state);
  return message && isAIMessage(message) ? message : undefined;
}

export async function pendingApprovalsFor(
  calls: Array<{ id?: string; name: string; args: Record<string, unknown> }>,
  toolContext: ToolContext,
  tools: ToolDefinition[],
): Promise<PendingApproval[]> {
  const pending: PendingApproval[] = [];
  for (const call of calls) {
    const tool = findTool(call.name, tools);
    if (!tool?.approvalReason) continue;
    const reason = await tool.approvalReason(call.args as never, toolContext);
    if (reason) {
      pending.push({
        id: call.id ?? `${call.name}-${pending.length}`,
        name: tool.name,
        title: tool.title,
        args: call.args,
        reason,
        permission: tool.permission,
      });
    }
  }
  return pending;
}

function mergeSignals(a: AbortSignal | undefined, b: AbortSignal | undefined): AbortSignal | undefined {
  if (!a) return b;
  if (!b) return a;
  if (typeof AbortSignal !== 'undefined' && 'any' in AbortSignal) {
    return (AbortSignal as unknown as { any: (signals: AbortSignal[]) => AbortSignal }).any([a, b]);
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (a.aborted || b.aborted) controller.abort();
  a.addEventListener('abort', abort, { once: true });
  b.addEventListener('abort', abort, { once: true });
  return controller.signal;
}

export function buildAgentGraph(deps: AgentGraphDeps) {
  const tools: ToolDefinition[] = deps.tools ?? ALL_TOOLS;
  const ctx = deps.toolContext;
  const options = deps.options;
  const toolMap = new Map(tools.map((tool) => [tool.name, tool]));

  const agentNode = async (state: AgentStateType, config?: LangGraphRunnableConfig) => {
    const messages: BaseMessage[] = [
      new SystemMessage(
        buildSystemPrompt({
          workspaceName: options.workspaceName,
          fileCount: options.fileCount,
          locale: options.locale,
        }),
      ),
      ...state.messages,
    ];
    // Stream the model call so the runtime sees real token events (TTFT) and
    // the graph still receives one aggregated AI message.
    const stream = await deps.model.stream(messages, config);
    let response: AIMessageChunk | undefined;
    for await (const chunk of stream) {
      response = response ? response.concat(chunk) : chunk;
    }
    if (!response) {
      throw new AgentError('graph_failed', 'The model returned no output');
    }
    const pending = await pendingApprovalsFor(response.tool_calls ?? [], ctx, tools);
    return {
      messages: [response],
      iterations: state.iterations + 1,
      pendingApprovals: pending,
      status: 'running' as const,
      turnId: turnIdentity(state),
    };
  };

  // Human approval gate.
  //
  // LangGraph 1.7's interrupt() depends on AsyncLocalStorage, which browsers
  // do not provide (its mock implementation returns no config, so interrupt()
  // throws outside Node). The runtime instead uses the framework's compile-time
  // breakpoint: the graph pauses *after* this node, the UI reads the pending
  // calls from state, and the user's decision is written back with
  // graph.updateState() before the graph is resumed. The pause itself is
  // checkpointed by LangGraph, so it survives a reload.
  const approvalNode = (state: AgentStateType) => {
    const pending = state.pendingApprovals ?? [];
    if (pending.length === 0) return { pendingApprovals: [] };
    return { pendingApprovals: pending, status: 'awaiting_approval' as const };
  };

  const toolsNode = async (state: AgentStateType, config?: LangGraphRunnableConfig) => {
    const ai = lastAiMessage(state);
    if (!ai) return {};
    const messages: BaseMessage[] = [];
    const trace: ToolTraceEntry[] = [];
    const runSignal = config?.signal ?? ctx.signal;
    // Loop protection is run-scoped. `state.toolTrace` is the session history
    // (it survives across turns for the inspector and the trace export), so the
    // guard counts only entries that belong to the turn being executed now.
    const turnId = turnIdentity(state);
    const turnTrace = (state.toolTrace ?? []).filter((entry) => (entry.turnId ?? 0) === turnId);

    const handled: Array<{ id: string; name: string; args: Record<string, unknown>; error?: string }> = [];
    for (const call of ai.tool_calls ?? []) {
      handled.push({ id: call.id ?? '', name: call.name, args: (call.args ?? {}) as Record<string, unknown> });
    }
    for (const invalid of ai.invalid_tool_calls ?? []) {
      handled.push({ id: invalid.id ?? '', name: invalid.name ?? 'unknown', args: {}, error: invalid.error ?? 'Invalid tool arguments' });
    }

    for (const call of handled) {
      const tool = toolMap.get(call.name);
      const startedAt = Date.now();
      const baseTrace = {
        id: call.id || `${call.name}-${startedAt}`,
        name: call.name,
        title: tool?.title ?? call.name,
        args: call.args,
        at: startedAt,
        turnId,
      };
      if (!tool) {
        const message = `Unknown tool: ${call.name}. Available tools: ${tools.map((t) => t.name).join(', ')}`;
        messages.push(new ToolMessage({ content: JSON.stringify({ error: { kind: 'unknown_tool', message } }), tool_call_id: call.id, name: call.name, status: 'error' }));
        trace.push({ ...baseTrace, ok: false, durationMs: 0, resultPreview: message, error: message, errorKind: 'unknown_tool' });
        continue;
      }
      const parsed = tool.inputSchema.safeParse(call.args);
      if (call.error || !parsed.success) {
        const issues = parsed.success ? [] : parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);
        const message = call.error ?? `Invalid arguments: ${issues.join('; ')}`;
        messages.push(
          new ToolMessage({
            content: JSON.stringify({ error: { kind: 'invalid_arguments', message, issues } }),
            tool_call_id: call.id,
            name: call.name,
            status: 'error',
          }),
        );
        trace.push({ ...baseTrace, ok: false, durationMs: 0, resultPreview: message, error: message, errorKind: 'invalid_arguments' });
        continue;
      }

      // Explicit approval, computed from the call itself.
      const reason = tool.approvalReason ? await tool.approvalReason(parsed.data as never, ctx) : null;
      if (reason) {
        const decision = (state.approvals ?? []).find((item) => item.toolCallId === call.id);
        if (!decision || !decision.approved) {
          const message = decision
            ? 'The user denied this action. Do not retry it without a new, explicit request.'
            : 'This action requires user approval, and no approval was recorded.';
          messages.push(
            new ToolMessage({
              content: JSON.stringify({ error: { kind: 'permission_denied', message, approvalRequired: reason } }),
              tool_call_id: call.id,
              name: call.name,
              status: 'error',
            }),
          );
          trace.push({ ...baseTrace, ok: false, durationMs: 0, resultPreview: message, error: message, errorKind: 'permission_denied', denied: true, approvalReason: reason });
          continue;
        }
      }

      // Loop-abuse guard: the same call three times inside one turn is
      // refused. Tool-call identity is checked first: a call id that already
      // executed in this turn is never executed twice.
      const hash = argsHash(call.name, call.args);
      const alreadyRan = turnTrace.some((entry) => entry.id && entry.id === call.id && entry.ok && !entry.errorKind);
      const repeats = turnTrace.filter((entry) => argsHash(entry.name, entry.args) === hash && entry.ok).length;
      if (alreadyRan || repeats >= 2) {
        const message = 'Identical tool call repeated too many times in this turn. Stop and report the result instead of retrying.';
        messages.push(new ToolMessage({ content: JSON.stringify({ error: { kind: 'loop_abuse', message } }), tool_call_id: call.id, name: call.name, status: 'error' }));
        trace.push({ ...baseTrace, ok: false, durationMs: 0, resultPreview: message, error: message, errorKind: 'loop_abuse' });
        continue;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), options.toolTimeoutMs);
      const signal = mergeSignals(runSignal, controller.signal);
      config?.writer?.({
        type: 'tool_start',
        name: call.name,
        title: tool.title,
        toolCallId: call.id,
        args: call.args,
        at: startedAt,
      });
      try {
        const output = await tool.execute(parsed.data as never, { ...ctx, signal });
        const validated = tool.outputSchema.safeParse(output.data);
        if (!validated.success) {
          throw new AgentError('tool_failed', `Tool output failed schema validation: ${validated.error.issues.map((i) => i.message).join('; ')}`);
        }
        const durationMs = Date.now() - startedAt;
        const content = truncate(output.content);
        messages.push(
          new ToolMessage({
            content,
            tool_call_id: call.id,
            name: call.name,
            status: 'success',
            ...(output.artifact ? { artifact: output.artifact } : {}),
          }),
        );
        trace.push({
          ...baseTrace,
          ok: true,
          durationMs,
          resultPreview: content.slice(0, 400),
          ...(output.artifact ? { artifactKind: (output.artifact as { kind?: string }).kind } : {}),
        });
        config?.writer?.({
          type: 'tool_end',
          name: call.name,
          title: tool.title,
          toolCallId: call.id,
          ok: true,
          durationMs,
          preview: content.slice(0, 400),
          at: Date.now(),
        });
      } catch (error) {
        const durationMs = Date.now() - startedAt;
        const aborted = controller.signal.aborted && !runSignal?.aborted;
        const kind = aborted ? 'tool_timeout' : error instanceof AgentError ? error.kind : 'tool_failed';
        const message = aborted
          ? `Tool timed out after ${options.toolTimeoutMs}ms.`
          : redact((error as Error).message || 'Tool execution failed');
        messages.push(
          new ToolMessage({
            content: JSON.stringify({ error: { kind, message } }),
            tool_call_id: call.id,
            name: call.name,
            status: 'error',
          }),
        );
        trace.push({ ...baseTrace, ok: false, durationMs, resultPreview: message, error: message, errorKind: kind });
        config?.writer?.({
          type: 'tool_end',
          name: call.name,
          title: tool.title,
          toolCallId: call.id,
          ok: false,
          durationMs,
          preview: message,
          errorKind: kind,
          at: Date.now(),
        });
      } finally {
        clearTimeout(timer);
      }
    }

    // Approvals are single-use: clearing them here means a later tool call
    // cannot inherit an earlier decision, even with a reused id.
    return { messages, toolTrace: trace, status: 'running' as const, approvals: [], pendingApprovals: [] };
  };

  // The limit node must also answer every tool call it drops. An assistant
  // message with tool_calls and no matching tool results is invalid history:
  // the next request to an OpenAI-compatible provider fails with a 400, so a
  // stopped run used to poison the rest of the session.
  const limitNode = async (state: AgentStateType) => {
    const ai = lastAiMessage(state);
    const skipped: BaseMessage[] = (ai?.tool_calls ?? [])
      .filter((call) => Boolean(call.id))
      .map(
        (call) =>
          new ToolMessage({
            content: JSON.stringify({
              error: {
                kind: 'iteration_limit',
                message: 'Tool call skipped: the iteration limit was reached before this call could run.',
              },
            }),
            tool_call_id: call.id as string,
            name: call.name,
            status: 'error',
          }),
      );
    return {
      messages: [...skipped, new AIMessage({ content: options.limitMessage })],
      status: 'max_iterations' as const,
      iterations: state.iterations,
    };
  };

  const routeAfterAgent = async (state: AgentStateType) => {
    const ai = lastAiMessage(state);
    const calls = ai?.tool_calls ?? [];
    if (!calls.length) return 'end';
    if (state.iterations >= options.maxIterations) return 'limit';
    return (state.pendingApprovals ?? []).length ? 'approval' : 'tools';
  };

  const routeAfterTools = (state: AgentStateType) => {
    const ai = lastAiMessage(state);
    if (ai && ai.tool_calls?.length && state.iterations >= options.maxIterations) return 'limit';
    return 'agent';
  };

  const checkpointer = deps.checkpointer ?? new MemorySaver();
  const graph = new StateGraph(AgentState)
    .addNode('agent', agentNode)
    .addNode('approval', approvalNode)
    .addNode('tools', toolsNode)
    .addNode('limit', limitNode)
    .addEdge(START, 'agent')
    .addConditionalEdges('agent', routeAfterAgent, {
      tools: 'tools',
      approval: 'approval',
      limit: 'limit',
      end: END,
    })
    .addEdge('approval', 'tools')
    .addConditionalEdges('tools', routeAfterTools, {
      agent: 'agent',
      limit: 'limit',
    })
    .addEdge('limit', END);

  return graph.compile({ checkpointer, interruptAfter: ['approval'] });
}

export type CompiledAgentGraph = ReturnType<typeof buildAgentGraph>;

/** Build the first user turn (attachments are folded into the message text). */
export function buildUserMessage(text: string, attachmentNotes: string[] = []): HumanMessage {
  const content = attachmentNotes.length
    ? `${text}\n\n[Attached files]\n${attachmentNotes.map((note) => `- ${note}`).join('\n')}`
    : text;
  return new HumanMessage(content);
}
