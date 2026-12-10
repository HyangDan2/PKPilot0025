# Mock Mode Specification — Rúna (PKPilot0025)

Version 1.0 · WO-BNA-02 · 2026-12-10

Mock Mode is a **keyless demo of the real runtime**. The language model is simulated; the graph, tools, workspace, checkpointer, approval flow, cancellation and inspector are the production ones.

> Banner shown in the application: **MOCK MODE — Simulated model, real runtime.**
> The model is simulated. Tools, workspace files, checkpoints and the inspector are real. No API key is read and no request leaves this browser.

---

## 1. Entry points

| Entry | Behaviour |
| --- | --- |
| Landing `Try Demo — No API Key Required` | `…/PKPilot0025/app/?mode=mock` |
| Landing `Try Demo` (header) | same |
| First run → *Try Demo Without API Key* | sets `mode: 'mock'`, continues onboarding-free |
| Header mode chip | toggles Real ⇄ Mock (guarded while a run is in flight) |
| Settings (persisted) | `mode` is part of `runa.settings.v1`; provider profiles are untouched when switching |

`?mode=mock` only selects a mode. It never supplies a provider, a key or a workspace. Unknown values are ignored (`src/agent/executionMode.ts → modeFromSearch`).

---

## 2. Architecture

```
                    ┌──────────── same in both modes ────────────┐
?mode=mock → App → useAgentRuntime → AgentRuntime → buildAgentGraph → AgentState
                                          │                 │
                                          │                 ├─ toolsNode → ALL_TOOLS (11) → IndexedDB workspace
                                          │                 └─ IndexedDbCheckpointSaver (demo_thread_*)
                                          │
                                   deps.model ← createChatModel({mode})
                                          │
                         real: OpenAICompatibleChatModel
                         mock: MockLLMAdapter  ← the only swap
```

The mock adapter receives the message array exactly as the real adapter would and returns `AIMessageChunk`s with text and/or `tool_calls`. It has no network, no workspace access and no provider reference. See `EXECUTION_PARITY_REPORT.md`.

`MockLLMAdapter` (`src/agent/mockModel.ts`):

- resolves a scenario from its `HumanMessage` tail (keyword score; stable for the turn),
- counts tool messages since the last human message to choose the next step,
- renders `{{tool:N}}`, `{{tool:N.body}}`, `{{tool:N.json.path}}` placeholders from previous tool output,
- builds a chart step from a real `csv_analyze` aggregate (`label: value (n=…)` lines),
- stops with an explanatory answer if any tool result is an error (no invented success),
- streams tokens with a small artificial delay and records that delay separately,
- never emits `usage_metadata`, so tokens display as `SIMULATED`.

---

## 3. Scenario library (M01–M12)

Source of truth: `src/agent/mock/MOCK_SCENARIO_LIBRARY.json` (version 1). Each entry has `id`, `key`, `titles` (en/ko/ja), `summary`, `tools`, `keywords`, `minScore`, `prompts` (en/ko/ja), `steps`, optional `stepDelayMs`, optional `errorNote`.

| ID | Scenario | Real tools executed | Demonstrates |
| --- | --- | --- | --- |
| M01 | Basic conversation | none | one agent node, streaming, checkpoint |
| M02 | Single tool call | `calculator` | tool result quoted in the answer (1484) |
| M03 | CSV analysis | `workspace_read_file`, `csv_analyze` ×2 | real statistics and monthly aggregate |
| M04 | Chart from CSV | read → `csv_analyze` → `create_chart` | chart derived from real numbers, SVG saved |
| M05 | JSON processing | read → `json_process` ×2 | path lookup and key count |
| M06 | Document summary | read → `workspace_write_file` | file created and visible in the explorer |
| M07 | Multi-step workspace | read → write → search | three sequential calls, search finds the new file |
| M08 | Approval gate | read → overwrite (gated) | approval breakpoint; deny leaves the file unchanged |
| M09 | External HTTP blocked | `http_request` (refused) | zero egress, honest block message |
| M10 | Checkpoint and resume | read → write (slow steps) | checkpoint after every node; reload & resume |
| M11 | Cancellation | slow calculator chain | Stop aborts the graph; no further tool runs |
| M12 | Iteration limit | 8 planned calculator calls | `max_iterations` reported, dropped calls answered |

**Unsupported prompts.** A prompt that matches no scenario produces a message that lists the 12 scenarios and their sample prompts, and offers the Real Mode path. Mock Mode never fabricates a normal answer for an unsupported prompt (`unsupportedText()`).

Selection is deterministic: keyword hits on the last human message, highest score wins, ties go to the earlier entry; `minScore` prevents accidental matches (M01 needs two of *langgraph / state graph / chain / 차이 / difference*).

---

## 4. Demo workspace isolation

| Namespace | Value |
| --- | --- |
| Workspace id | `demo_workspace` (`demo_` prefix) |
| Workspace name | `Demo workspace (Mock Mode)` |
| Session ids | `demo_session`, `demo_session_<stamp>` after a reset |
| Thread ids | `demo_thread_main`, `demo_thread_main_<stamp>` |
| Seed files | `data/sales-demo.csv`, `notes/meeting-demo.txt`, `docs/demo-brief.md`, `notes/policy.md`, `config/demo.json` |

- Real Mode lists only non-prefixed workspaces; Mock Mode lists only the demo workspace.
- `resetDemoWorkspace()` deletes demo sessions, their checkpoint threads and the demo workspace, then re-seeds. It never enumerates a non-demo record (`src/app/demoWorkspace.ts`).
- `exportDemoWorkspace()` produces the same ZIP format as a real workspace export.
- The workspace lock (`useWorkspaceLock`) still applies to the demo workspace.
- Clearing all data is a Settings action and removes the demo too; it is re-created on the next Mock Mode boot.

---

## 5. Blocking external calls and credentials

| Channel | Real Mode | Mock Mode |
| --- | --- | --- |
| LLM HTTP request | `OpenAICompatibleChatModel.request()` | none — adapter has no fetch |
| `http_request` tool | approval + private-host policy | `externalNetworkAllowed=false` → `permission_denied` before `fetch` |
| Provider key | read lazily at request time | never read; not passed to the factory branch |
| Service worker / assets | same-origin only | same |

The E2E suite registers a network listener and asserts that no `httpbin.org` request and no `/v1/chat/completions` request occurs during Mock Mode runs.

---

## 6. UI

- **Banner** (`data-testid="mock-banner"`): `MOCK MODE — Simulated model, real runtime.` plus the explanatory line; it disappears in Real Mode.
- **Scenario bar** (`mock-bar`): `MOCK` badge, scenario selector (`scenario-select`), one-line summary, `Use sample prompt`, `Export demo result`, `Reset demo workspace`.
- **Header chip** (`mode-toggle`): Real Mode / Mock Mode, `data-mode` attribute for tests.
- **First run**: Onboarding offers *Try Demo Without API Key* (`onboarding-start-demo`) or *Connect AI Provider*.
- **Composer**: status reads `Mock Mode · SIMULATED` instead of provider readiness.
- **Inspector**: execution mode metric (`execution-mode`), tokens `SIMULATED`, `Simulated delay` and `Real runtime time` (`simulated-delay`, `real-latency`), active scenario id.
- **Mode switch during a run**: a dialog (`confirm-mode-switch` / `cancel-mode-switch`) explains that switching cancels the run; confirm cancels and waits for the run to stop before switching.

All copy exists in English, Korean and Japanese (`src/i18n/{en,ko,ja}.json` → `mode`).

---

## 7. Error, cancellation and limit semantics

| Situation | Behaviour |
| --- | --- |
| Tool error | error `ToolMessage` in the transcript; adapter stops the plan and quotes the error |
| Denied approval | `permission_denied` tool result; scenario ends with a note that nothing was written |
| Stop pressed | graph aborted via `AbortSignal`; status `cancelled`; no further tool runs |
| Iteration limit | limit node answers skipped calls, status `max_iterations`, UI shows an error event |
| Unsupported prompt | guidance listing the 12 scenarios; no tool call, no fabricated answer |
| Reload mid-run | checkpoint restored; Resume continues; completed tools are not repeated |

---

## 8. What Mock Mode does **not** claim

- It does not measure or claim model intelligence. Token counts, TTFT and total latency include artificial delay and are labelled `SIMULATED`.
- It does not call any provider, so it cannot verify a provider, model or key.
- Its answers are written by the scenario library and quote the real tool output; they are not generated prose.
- The tool trace in the inspector is session-cumulative (the checkpointed state), so a scenario run may list tools from earlier runs in the same demo session. Reset the demo workspace for a clean trace.
