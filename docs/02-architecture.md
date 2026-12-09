# Architecture specification

## Process model

One document, one JavaScript runtime, no agent server. The application is a Vite
multi-page static site. Each page is a separate HTML entry sharing chunks.

```
HTML entry ─ React root ─ (app) App.tsx ─ useAgentRuntime ─ AgentRuntime ─ graph.streamEvents
                                     └ (workbench) workspaceStore / checkpointSaver / tools
```

The only outbound traffic is:

1. `POST {baseUrl}/chat/completions` — chat, optional streaming.
2. `GET {baseUrl}/models` — listing, user initiated.
3. Capability probe requests — user initiated.
4. `http_request` tool calls — only after policy/approval.

There is no analytics endpoint, font CDN or remote image.

## Graph contract

```ts
buildAgentGraph({ model, toolContext, options, checkpointer }) → CompiledStateGraph
```

Nodes:

| Node | Input | Output | Failure |
| --- | --- | --- | --- |
| `agent` | messages | assistant message, `iterations + 1`, `pendingApprovals` | provider error → run fails with typed error |
| `approval` | `pendingApprovals` | unchanged | never fails |
| `tools` | last tool calls | tool messages, `toolTrace`, cleared approvals | per-tool catch → error ToolMessage |
| `limit` | — | stop message, `status: max_iterations` | — |

Edges:

```
START → agent
agent → approval   if pendingApprovals.length > 0
agent → tools      if last message has tool_calls
agent → limit      if iterations >= maxIterations
agent → END        otherwise
approval → tools   (static edge, paused by interruptAfter)
tools → agent
limit → END
```

`interruptAfter: ['approval']` pauses *after* the approval node. The runtime reads
`state.values.pendingApprovals`, renders the dialog, then writes
`graph.updateState(config, { approvals, pendingApprovals: [] })` and resumes with
`graph.streamEvents(null, config)`.

## State schema

| Channel | Type | Reducer |
| --- | --- | --- |
| `messages` | `BaseMessage[]` | `messagesStateReducer` |
| `iterations` | number | replace |
| `toolTrace` | `ToolTraceEntry[]` | concat |
| `approvals` | `{toolCallId, approved, note?}[]` | replace |
| `pendingApprovals` | `{toolCallId, name, args, reason}[]` | replace |
| `status` | `idle/running/completed/...` | replace |

`ToolTraceEntry` carries `id`, `name`, `args`, `ok`, `durationMs`, `resultPreview`,
`approvalReason`, `errorKind`, `denied` and `at`.

## Runtime controller

`AgentRuntime` owns one session thread:

| Method | Purpose |
| --- | --- |
| `send(text, attachments?)` | Append human message, start a run |
| `stop()` | Abort the fetch/stream; status `cancelled` |
| `loadState()` | Read the latest checkpoint, restore messages, detect interrupted work |
| `resumeInterrupted()` | `streamEvents(null)` |
| `regenerate()` | Remove the last assistant message and run again |
| `buildTraceExport()` | Redacted JSON trace |
| `getGraphStructure()` | Nodes/edges from `graph.getGraphAsync()` |
| `markFailed(kind, message)` | Surface a load failure to the UI |

Events are appended to a bounded list (400) and emitted to React with rAF
batching. Metrics: `ttftMs`, `totalMs`, `llmCalls`, `toolCalls`, `iterations`.
Tokens come from provider usage when present; otherwise the adapter reports zero
rather than estimating.

## Provider contract

`OpenAICompatibleChatModel extends BaseChatModel`:

- `_generate` for non-streaming calls (capability probe, tests).
- `_streamResponseChunks` parses SSE, emits `AIMessageChunk` deltas, calls
  `runManager.handleLLMNewToken` for graph streaming, buffers tool-call arguments
  by index and emits a final chunk with complete `tool_calls` and usage.
- `getApiKey()` is evaluated per request.
- Errors become `AgentError` with a `kind` from `ErrorKind`.

## Storage contract

Database `runa` v1:

| Store | Key | Index |
| --- | --- | --- |
| `workspaces` | `id` | — |
| `files` | `[workspaceId, path]` | `by_workspace` |
| `sessions` | `id` | `by_workspace` |
| `checkpoints` | `[threadId, ns, checkpointId]` | `by_thread` |
| `writes` | `[threadId, ns, checkpointId, writeKey]` | `by_thread` |
| `meta` | `key` | — |

`IndexedDbCheckpointSaver` serializes through `this.serde`, returns
`pendingWrites` sorted by `(taskPath, taskId, idx)`, and is idempotent per
`(taskId, idx)`.

## Rendering

- Three-column CSS grid on desktop; body does not scroll; each panel does.
- Breakpoints: >1180 three columns, 901–1180 inspector overlay, ≤900 drawers.
- Mobile: 100dvh, safe-area insets, bottom dock, 44 px targets.
- Theme via `data-theme` and CSS custom properties; no flash because the theme is
  applied before paint from settings.

## Error flow

```
HTTP status ─ classifyHttpError ─┐
fetch TypeError ─ classifyFetchFailure ─┤→ AgentError{kind}
graph exception ─ toAgentError ─────────┘
        │
        ├─ runtime snapshot.error → chat error card + i18n message
        ├─ trace entry errorKind
        └─ redacted before display/export
```

## Extension points

- Add a tool: `src/tools/*` + registry.
- Add a provider quirk: adapter only; never the graph.
- Add a locale: `src/i18n/<code>.json` + `LOCALES`.
- Add a page: Vite input + entry; dashboards share `src/dashboard/Charts.tsx`.
