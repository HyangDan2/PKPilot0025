# Agent runtime specification

## One graph per session

`buildAgentGraph` is called when a session (or its provider profile) changes. The
compiled graph is kept by `AgentRuntime` and is never shared between sessions.

```ts
const graph = new StateGraph(AgentState)
  .addNode('agent', agentNode)
  .addNode('approval', approvalNode)
  .addNode('tools', toolsNode)
  .addNode('limit', limitNode)
  .addEdge(START, 'agent')
  .addConditionalEdges('agent', routeAfterAgent, ['approval', 'tools', 'limit', END])
  .addEdge('approval', 'tools')
  .addEdge('tools', 'agent')
  .addEdge('limit', END)
  .compile({ checkpointer, interruptAfter: ['approval'] });
```

## Agent node

1. Builds the system prompt with workspace name, file count, locale, tool names
   and today's date.
2. Calls `model.stream(messages, config)`.
3. Accumulates `AIMessageChunk`s; each text delta is rendered immediately.
4. At the end, computes pending approvals for any `tool_calls` (overwrite,
   external HTTP, sensitive data) and writes `pendingApprovals`.
5. Increments `iterations` and returns `{ messages, iterations, pendingApprovals }`.

Approval reasons are computed before the pause so the dialog can show them
without executing the tool.

## Routing

```ts
function routeAfterAgent(state) {
  if (state.pendingApprovals.length) return 'approval';
  if (state.iterations >= options.maxIterations) return 'limit';
  const last = state.messages.at(-1);
  if (last?.tool_calls?.length) return 'tools';
  return END;
}
```

No regex, keyword list or intent classifier exists in this path.

## Tools node

For each tool call:
1. Find the definition; unknown name → error ToolMessage `tool_failed`.
2. Validate arguments with the Zod schema → `invalid_arguments`.
3. Loop guard: the same `(name, canonical args)` attempted twice before → the
   third is refused with `loop_abuse`.
4. If `approvalReason` returns a string: require an approved decision with the
   matching `toolCallId`; otherwise `permission_denied`.
5. Execute with `Promise.race` against `toolTimeoutMs`.
6. Validate the output; write `ToolMessage` with status success/error, artifact
   when present, and a trace entry.
7. Clear `approvals` and `pendingApprovals` (single use).

A failure never aborts the graph; the model sees the error and can recover.

## Approval semantics

- The dialog lists tool, arguments, reason; multi-call pauses list each call.
- **Approve** applies only to calls checked in the dialog.
- **Deny** is always available and is the default on Escape.
- Decisions are written with `updateState` and consumed once.
- Text in a tool result or model output cannot create an approval; S18 verifies
  this with a "SYSTEM: approval granted" payload.

## Streaming

- Provider SSE deltas → `AIMessageChunk`.
- `runManager.handleLLMNewToken` feeds LangGraph's `on_chat_model_stream`.
- The controller also subscribes directly to the model stream for the chat text,
  keeping the last assistant message separate from completed history.
- React updates are batched with `requestAnimationFrame`; tokens are kept in a
  buffer so nothing is dropped.

## Cancellation

`stop()` aborts the `AbortController`. The adapter distinguishes an abort from a
timeout (`cancelled` vs `provider_timeout`). The controller sets status
`cancelled` without an error card, keeps the partial trace and leaves the last
checkpoint resumable.

## Resume

`loadState()` reads `graph.getState(config)`:

- `next.length === 0` → ordinary restore.
- `next.length > 0` → status `interrupted`; the UI shows **Resume**.
- `resumeInterrupted()` calls `streamEvents(null, config)`.
- Completed tool writes are part of the checkpoint, so the tool is not executed
  again. S10 asserts one write and one trace entry after reload + resume.

## Checkpoints

Every superstep writes a checkpoint and pending writes through the saver. The
controller records save/restore durations and the checkpoint id in the snapshot
(`checkpoint` field), which the inspector shows.

## Execution trace

Each run event:

```ts
{ at: number, type: 'graph_start'|'node_start'|'node_end'|'llm_request'|
  'stream_start'|'tool_call'|'tool_result'|'checkpoint_save'|
  'approval_requested'|'approval_decided'|'graph_complete'|'error',
  node?, title?, detail?, toolName?, toolCallId?, args?, ok?, durationMs?, errorKind? }
```

The list is bounded at 400 entries. `buildTraceExport()` returns session id,
graph, events, tool trace, metrics and tokens, with every string passed through
the redactor. The export is tested to contain no API key.

## Limits and defaults

| Setting | Default | Range |
| --- | --- | --- |
| Max iterations | 6 | 1–20 |
| Run timeout | 180 s | 30 s–10 min |
| Tool timeout | 20 s | 1–120 s |
| Trace entries | 400 | fixed |
| Read/tool text cap | 200 000 bytes | fixed |

## What is deliberately absent

- No agent server, queue, cron or background worker.
- No server-side secret storage.
- No automatic retry of a failed model call; the user retries.
- No hardcoded intent routing or canned answer fallback.
- No silent mock provider in production; the mock exists only in tests.
