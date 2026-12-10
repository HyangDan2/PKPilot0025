# Execution Parity Report — Real Mode vs Mock Mode

**WO-BNA-02 · Rúna (PKPilot0025) · beta @ abfa7d4 + WO-BNA-02 commits · 2026-12-10**

The claim this report has to support: *Real Mode and Mock Mode run the same LangGraph runtime. Only the provider adapter differs.* It is supported at code level (same module identities), at behaviour level (same compiled graph, same state schema, same tool executions), and by automated tests that fail if either mode drifts.

---

## 1. The single swap point

```
src/agent/modelFactory.ts
    createChatModel({ mode: 'real', real })  → new OpenAICompatibleChatModel(...)
    createChatModel({ mode: 'mock', mock })  → new MockLLMAdapter(...)
```

Both classes extend `BaseChatModel<BaseLanguageModelCallOptions>` from `@langchain/core`. The graph calls `deps.model.stream(messages, config)` in `agentNode` and never inspects the class.

`src/app/useAgentRuntime.ts` is the only caller. In Real Mode it passes `{ baseUrl, modelId, getApiKey, tools, temperature, requestTimeoutMs }`. In Mock Mode it passes `{ locale, onSimulatedDelay, onResolution }` and **no provider object exists in that branch**, so no base URL or key can be read.

| Layer | Real Mode | Mock Mode | Same? |
| --- | --- | --- | --- |
| `AgentRuntime` (`src/runtime/controller.ts`) | same class | same class | ✅ |
| `buildAgentGraph` (`src/agent/graph.ts`) | same function | same function | ✅ |
| `AgentState` (`src/agent/state.ts`) | same Annotation.Root | same Annotation.Root | ✅ |
| Tool registry (`src/tools/index.ts` → `ALL_TOOLS`) | 11 tools | 11 tools | ✅ |
| Tool execution node | `toolsNode` | `toolsNode` | ✅ |
| Checkpointer (`src/storage/checkpointSaver.ts`) | `IndexedDbCheckpointSaver` | `IndexedDbCheckpointSaver` | ✅ |
| Event stream (`graph.streamEvents`, v2) | same | same | ✅ |
| Runtime inspector (`src/app/Inspector.tsx`) | same component | same component | ✅ |
| Approval breakpoint (`interruptAfter: ['approval']`) | same | same | ✅ |
| Provider adapter | `OpenAICompatibleChatModel` | `MockLLMAdapter` | ❌ **only here** |

No `if (mode === 'mock')` exists inside `src/agent/graph.ts`, `src/runtime/controller.ts`, `src/tools/*`, or `src/storage/*`. The only mode-aware points are:

1. `modelFactory.ts` (the swap),
2. `useAgentRuntime.ts` (what the factory receives; `externalNetworkAllowed`),
3. presentation (banner, scenario bar, mode chip, inspector labels).

---

## 2. Compiled graph equality (measured)

`tests/integration/mode-isolation.test.ts` builds two graphs against the same workspace, one with `OpenAICompatibleChatModel`, one with `createChatModel({mode:'mock'})`, then compares `getGraphAsync()`:

```
nodes (both): ['__end__', '__start__', 'agent', 'approval', 'limit', 'tools']
edges (both): identical JSON (same source/target/conditional entries)
state channels (both): approvals, iterations, messages, pendingApprovals, status, toolTrace
```

The test fails if a node, edge, conditional target or channel is added to one mode only.

Graph shape (both modes):

```
START → agent
agent → tools      (conditional: tool_calls present, below the limit)
agent → approval   (conditional: a call requires approval)
agent → limit      (conditional: limit reached with pending calls)
agent → END        (conditional: no tool calls)
approval → tools
tools → agent      (conditional: default)
tools → limit      (conditional: limit reached)
limit → END
```

---

## 3. Identical tool execution

Both modes execute the same 11 tools from the same registry, with the same zod schemas, the same approval computation (`approvalReason`) and the same workspace interface.

Verified per scenario in `tests/integration/mock-mode.test.ts`:

| Scenario | Real tool calls executed |
| --- | --- |
| M02 | `calculator` → 1484 |
| M03 | `workspace_read_file` → `csv_analyze` (describe) → `csv_analyze` (group_by) |
| M04 | `workspace_read_file` → `csv_analyze` → `create_chart` (SVG + JSON written under `charts/`) |
| M05 | `workspace_read_file` → `json_process` (get) → `json_process` (length) |
| M06 | `workspace_read_file` → `workspace_write_file` (file exists afterwards) |
| M07 | read → write → search (search finds the file just written) |
| M08 | read → `workspace_write_file` overwrite gated by the approval breakpoint (approve writes, deny does not) |
| M09 | `http_request` refused at execution, `fetch` spy never called |
| M10 | read → write, checkpoint present after the run |
| M12 | 8 planned calls, limit stops the run and every emitted call is answered |

The mock adapter only *chooses* the calls; LangGraph executes them. It reads previous tool results from the message history (never from the workspace) to fill later arguments, e.g. M04 feeds the real `csv_analyze` output into `create_chart`, and every final answer quotes the actual tool content.

---

## 4. Checkpoint parity and isolation

Both modes use `IndexedDbCheckpointSaver` (implements `BaseCheckpointSaver`), so:

- checkpoints are written after every node in both modes,
- approval pauses survive a reload in both modes,
- resumed runs do not repeat completed tool writes (`putWrites` idempotency).

Isolation is by `thread_id`. Demo sessions use `demo_thread_*`; the demo workspace id is `demo_workspace`. `tests/integration/mode-isolation.test.ts` writes two threads through one graph and asserts each thread reads back only its own messages; `tests/integration/mock-mode.test.ts` asserts demo reset does not touch a real workspace or session, even when both exist in the same IndexedDB.

---

## 5. Telemetry parity and the one intentional difference

The inspector consumes `RuntimeSnapshot` from `AgentRuntime.streamEvents` in both modes: node start/end, graph transitions, tool call/result with args and duration, checkpoint save, errors, cancellation.

Mock Mode adds two fields (`mode`, `mock`) and deliberately marks what cannot be real:

- **tokens** → `SIMULATED` (the adapter emits no `usage_metadata`; the runtime totals stay 0),
- **simulated delay** → accumulated per-token and per-step sleep, reported separately,
- **real runtime time** → `totalMs − simulatedDelayMs`, so graph/tool/checkpoint cost is still measurable.

The benchmark (`docs/benchmarks/benchmark_mock.json`) reports both columns: P50 2,000 ms total, of which P50 1,940 ms is simulated delay → P50 60 ms of real runtime.

---

## 6. What would break parity (and is therefore forbidden)

- A mock-only graph, orchestrator or tool executor — not present.
- Timer-driven fake node transitions — not present; nodes come from LangGraph events.
- Automatic fallback to Mock when Real Mode errors — not present; `handleSend` in Mock Mode never inspects provider readiness, and Real Mode errors surface as errors (`classifyFetchFailure`). There is no code path that swaps the adapter at runtime after construction.
- Mock routing mixed into Real Mode — not present; the factory receives a literal `mode` from settings and the mock branch has no provider reference.

---

## 7. Reproduce

```bash
npm run typecheck
npx vitest run tests/integration/mode-isolation.test.ts tests/integration/mock-mode.test.ts
npx playwright test --project=chromium tests/e2e/mock-mode.spec.ts
node scripts/benchmark-mock.mjs
```
