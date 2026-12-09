# Architecture

Rúna is a static single-page application. Everything that makes it an agent runs
in the browser: the LangGraph runtime, the tools, the workspace and the
checkpointer. The only outbound request is the chat completion (and the optional
model list) to the provider the user registered.

```
Browser tab
┌──────────────────────────────────────────────────────────────────────┐
│ React UI (landing · app · docs · report · qa · benchmark)             │
│   Chat · Sidebar · Inspector · Settings · Dashboards                  │
│        │                                                             │
│   AgentRuntime (src/runtime/controller.ts)                            │
│     events · metrics · trace · checkpoint events · approval state     │
│        │                                                             │
│   LangGraph StateGraph (src/agent/graph.ts)                           │
│     START → agent → conditional edge → tools / approval → agent → END │
│        │                    │                                        │
│   ChatModel adapter    Tool registry (11)                            │
│        │                    │                                        │
│   IndexedDB checkpointer   IndexedDB workspace                       │
└────────┼──────────────────────────────────────────────────────────────┘
         │ HTTPS · SSE · user's key (memory only)
   OpenAI-compatible provider
```

## Layers

| Layer | Responsibility | Key files |
| --- | --- | --- |
| Presentation | Shell, conversation, workspace explorer, inspector, settings, dashboards, docs | `src/app/*`, `src/dashboard/*`, `src/docs/*` |
| Runtime | Owns a run: input, streaming callbacks, node updates, metrics, checkpoint hooks, cancellation, resume, trace export | `src/runtime/controller.ts`, `src/app/useAgentRuntime.ts` |
| Agent | Graph definition, state channels, system prompt | `src/agent/graph.ts`, `src/agent/state.ts`, `src/agent/prompt.ts` |
| Provider | OpenAI-compatible chat model over `fetch`, SSE parser, tool-call accumulation, usage, error taxonomy | `src/agent/chatModel.ts`, `src/agent/provider.ts`, `src/agent/errors.ts` |
| Tools | 11 schema-validated tools, permission policy, path validation, HTTP SSRF guard | `src/tools/*` |
| Storage | IndexedDB schema, workspace/session CRUD, ZIP, checkpointer | `src/storage/*` |
| Foundation | HD2Lab tokens, brand marks, i18n, icons, Markdown renderer, modals | `src/styles/*`, `src/brand/*`, `src/i18n/*`, `src/ui/*` |

## Graph

`src/agent/graph.ts` compiles one graph per session:

```
START ─▶ agent ─┬─(no tool calls)──────────────▶ END
                ├─(approval pending)─▶ approval ─▶ tools ─▶ agent
                ├─(iteration cap)────▶ limit ───▶ END
                └─(tool calls)───────▶ tools ────▶ agent
```

- **agent** calls `model.stream(messages)` and accumulates `AIMessageChunk`.
  It writes the assistant message and, when present, `tool_calls`.
- **conditional** routes on the last message and `pendingApprovals`. There is no
  keyword router, regex intent detection or fallback template.
- **tools** validates arguments, applies the permission policy, enforces a
  per-call timeout, executes, and returns `ToolMessage`s plus a `toolTrace`
  entry. A tool error is returned as an error `ToolMessage` and the agent
  continues; it is never swallowed.
- **approval** is a synchronous pass-through node. The graph is compiled with
  `interruptAfter: ['approval']`, so the runtime pauses *after* the node. The UI
  writes decisions with `graph.updateState(config, { approvals, pendingApprovals: [] })`
  and resumes with `streamEvents(null, config)`.
- **limit** appends a stop message and ends the run when `iterations` reaches
  `maxIterations` (default 6).

Why `interruptAfter` and not `interrupt()`: LangGraph 1.7's dynamic `interrupt`
relies on `AsyncLocalStorage`, which browsers do not provide. The compile-time
breakpoint is the official browser-safe mechanism and was verified in Chromium.

## State

`src/agent/state.ts` defines `Annotation` channels:

| Channel | Reducer | Purpose |
| --- | --- | --- |
| `messages` | `messagesStateReducer` | Conversation, including tool messages |
| `iterations` | last value | Agent turns in this run |
| `toolTrace` | concatenate | Tool id, name, args, result preview, duration, error kind, approval reason |
| `approvals` | replace | Decisions for the current pause |
| `pendingApprovals` | replace | Calls waiting for the user |
| `status` | replace | running / completed / failed / cancelled / max_iterations |

## Streaming and metrics

The adapter emits real `on_chat_model_stream` events for each delta and calls
`runManager.handleLLMNewToken` so LangGraph's stream contains them. The runtime
batches React state updates with `requestAnimationFrame` while keeping every
token in its own buffer; completed messages replace the streaming text.

Measured per run: time to first token, total duration, LLM calls, tool calls,
iterations, input/output/total tokens, per-node durations and per-tool durations.
The inspector reads this snapshot; nothing is animated or estimated.

## Persistence

IndexedDB database `runa` (version 1) has six stores: `workspaces`, `files`
(composite key `[workspaceId, path]`), `sessions`, `checkpoints`
(`[threadId, ns, checkpointId]`), `writes` (`[threadId, ns, checkpointId, writeKey]`)
and `meta`.

`IndexedDbCheckpointSaver` extends `BaseCheckpointSaver` and delegates
serialization to `this.serde` (`dumpsTyped` / `loadsTyped`), so `BaseMessage`
instances and other LangChain objects round-trip. It implements `getTuple`,
`put`, `putWrites`, `deleteThread` and `list` with the contract's ordering:
pending writes sorted by task path, task id and index; `putWrites` idempotent per
`(taskId, idx)`.

Recovery paths:

| Situation | Behaviour |
| --- | --- |
| Reload after a completed run | The session's thread is read; messages and channels restore; status `completed` |
| Reload while a node is pending | `state.next` is non-empty → status `interrupted`; the composer shows **Resume**; resuming calls `streamEvents(null)` |
| Reload during a tool | The tool's pending write is restored; the tool is **not** executed again |
| Corrupt checkpoint | `checkpoint_corrupt` is raised, the UI offers a new session and leaves workspace files untouched |
| Storage blocked / quota | `storage_unavailable` / `storage_quota`, shown as a message with the ZIP export hint |

## Workspace

`workspaceStore.ts` normalises every path (rejects `..`, absolute paths,
backslashes and control characters), stores text or `Blob` content, derives
implicit folders, and supports rename/delete recursion and text search with line
numbers. Each workspace exports a ZIP with `manifest.json` + `files/…`; the full
data archive adds sessions, checkpoints and writes. Import validates the
manifest, all paths, the 500-file / 50 MB limits and rejects traversal as a whole
archive.

## Security boundary

See [docs/08-security.md](docs/08-security.md). In short: key in memory only;
redaction for traces and errors; Markdown escaped then sanitized with DOMPurify;
private/loopback HTTP blocked; external HTTP and overwrites require approval;
Web Locks gives one writer per workspace; model text can never approve a tool.

## Build and publication

Vite builds six HTML entries (`landing`, `app`, `docs`, `report`, `qa`,
`benchmark`) plus an unlinked `charts/` page used to extract chart SVGs. `base`
is `/PKPilot0025/`. Chunks are split for React, LangGraph, Markdown and the app.
A service worker precaches the two HTML entries and their hashed assets for an
offline shell; it never caches provider traffic.

GitHub Actions (`.github/workflows/pages.yml`) runs typecheck, unit tests and the
build, then deploys `dist/` to Pages. The workflow is committed but has not run:
`HyangDan2/PKPilot0025` does not exist yet.

## Why no server

A server would make the agent easier to secure and observe, but it would also
mean an account, a place to store keys, and a party that sees every prompt. The
brief asked for a browser-native agent, and the browser now has what that needs:
streaming fetch, IndexedDB, Web Locks and a main-thread LangGraph build with a
browser-safe checkpointer. The trade-offs — key re-entry after reload, storage
eviction, CORS, no server-side secrets — are documented rather than hidden.
