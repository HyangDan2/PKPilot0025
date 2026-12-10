# WO-BNA-02 — Source Code Audit (Rúna / PKPilot0025)

- **Work order**: WO-BNA-02 — Source Code Audit & Mock Mode
- **Repository**: `HyangDan2/PKPilot0025`
- **Branch / baseline**: `beta` @ `abfa7d41669f63bc1be66c940248036a180b658c`
- **Audit date**: 2026-12-10
- **Machine-readable list**: `CODE_AUDIT_FINDINGS.json` (26 findings)

This report records what the code actually did, not what the documentation claims. Every finding cites the file and the symbol or line where the behaviour is observable, and the test that now covers the fix.

---

## 0. Baseline before the audit

| Gate | Result |
| --- | --- |
| `tsc --noEmit` | PASS |
| `vitest run` | 76/76 PASS (8 files) |
| `eslint .` | PASS |
| `vite build` | PASS |
| Playwright Chromium E2E | 30/30 PASS |

A green baseline did **not** mean WO-BNA-02 was satisfied. Most P0/P1 findings are missing capability or latent defects that no existing test asserted.

---

## 1. Architecture

**What exists.** One `StateGraph` (`src/agent/graph.ts` → `buildAgentGraph`) with `agent → [approval] → tools → agent` and a `limit` node, compiled with the official `@langchain/langgraph` 1.7.7 checkpointer contract. The same module is used by every entry point; there is no second orchestrator. Tools (`src/tools/*`) are plain objects with zod input/output schemas; the workspace is a narrow `ToolWorkspace` interface over IndexedDB.

**What was missing.**

- `src/app/useAgentRuntime.ts` constructed `OpenAICompatibleChatModel` inline. There was no provider boundary, so a second provider could only be added by branching inside the React hook — exactly the forbidden "mock routing inside Real Mode" shape.
- No execution-mode type existed anywhere in `src/`. `settings.ts` had no `mode`, the URL was never read, and the inspector had no place to display one.

**Resolution.** The boundary is now `src/agent/modelFactory.ts`:

```
createChatModel({ mode: 'real', real: {...provider, key reader...} })
createChatModel({ mode: 'mock', mock: {...locale, timing callbacks...} })
```

The mock branch never receives the provider profile or the key reader (AUD-014). Everything above the boundary — `AgentRuntime`, `buildAgentGraph`, `AgentState`, `ALL_TOOLS`, `IndexedDbCheckpointSaver`, `streamEvents`, the inspector — receives a `BaseChatModel` and cannot tell the modes apart. This is proven in `tests/integration/mode-isolation.test.ts`.

**Decision on LangChain's official fake models (AUD-024).** `@langchain/core/utils/testing` ships `FakeStreamingChatModel` / `FakeListChatModel`. They replay a fixed list of responses (the streaming variant fakes by character), cannot resolve a scenario from the conversation or derive tool arguments from earlier tool results, and are test utilities that should not ship in an application bundle. They were evaluated and rejected; `MockLLMAdapter` implements the same `BaseChatModel` contract in ~250 lines and returns real `AIMessageChunk`s with `tool_calls`.

---

## 2. Functional defects found and fixed

### 2.1 Iteration limit corrupted the transcript (AUD-005, P1)

`limitNode` appended only `AIMessage(limitMessage)`. Because `routeAfterAgent` can route to `limit` while the last assistant message still carries `tool_calls`, the transcript ended with an assistant tool call and no tool response. Every OpenAI-compatible provider rejects the next request in that session (`tool_call_id` without a response). The node now emits one error `ToolMessage` per skipped call first.

Regression: `tests/integration/graph.test.ts` — "answers every tool call it drops at the iteration limit".

### 2.2 The iteration counter was cumulative (AUD-006, P1)

`AgentRuntime.send()` did not reset `state.iterations`. Once a session hit `maxIterations`, `routeAfterAgent` routed every later turn straight to `limit`, so the agent could never call a tool again. Reproduced in a browser probe (M12 followed by M08 produced the limit message again). `send()` and `regenerate()` now write `{ iterations: 0 }` before running a new turn.

Regression: `tests/integration/mock-mode.test.ts` — "a turn after the iteration limit still runs tools".

### 2.3 Limit runs were reported as completed (AUD-007, P1)

After the stream, `run()` set `status = 'completed'` whenever no approval was pending; the graph's `status` (`max_iterations`) was never read. The inspector and session list therefore claimed success. The runtime now reads `values.status` and maps `max_iterations` to the runtime status plus an error event.

Regression: `tests/e2e/mock-mode.spec.ts` M12.

### 2.4 Orphaned in-flight runs (AUD-008, P1)

`useAgentRuntime`'s cleanup only dropped the reference. Switching workspace, session or mode mid-run left the old graph streaming and writing checkpoints. `AgentRuntime.dispose()` now cancels a running graph, and the hook calls it on cleanup.

Regression: `tests/e2e/mock-mode.spec.ts` — mode switch guard.

### 2.5 Loop-abuse guard bypass (AUD-015, P2)

`argsHash` sorted only top-level keys (`JSON.stringify(args, Object.keys(args).sort())`). Reordering a nested object produced a different hash for an identical call. Replaced with a recursive stable stringify.

Regression: `tests/integration/graph.test.ts` — "hashes nested tool arguments stably".

---

## 3. Security

**Confirmed by reading the code.**

- API keys live in a module-level `Map` (`src/app/settings.ts`), are never serialised, and are redacted from traces/errors (`src/agent/redact.ts`). Verified by the existing `SEC-UI-02` E2E.
- `http_request` blocks private/loopback hosts, blocks HTTPS→HTTP mixed content, uses `redirect: 'manual'`, caps the body and requires approval except for allowlisted GETs.
- The approval decision is computed from the tool call, never from model text (`pendingApprovalsFor`, `toolsNode`).

**Gap fixed (AUD-009, P1).** Network egress was only prevented by the approval dialog. `ToolContext.externalNetworkAllowed` now exists; Mock Mode sets it `false`, `http_request.approvalReason` returns `null` in that mode (no approval offered for something that cannot run), and `execute()` throws `permission_denied` before any `fetch`. The test installs a fetch spy that throws if called and asserts it is never invoked.

**Credential isolation (AUD-014, P1).** The mock adapter is constructed without the provider profile. `mode-isolation.test.ts` asserts the mock model has no `fetchImpl` and no `getApiKey`, and that a key reader passed to the real branch is not called at construction time.

**Residual risk.** Checkpoints contain full message text (including tool results). They are only redacted on export. This is pre-existing and documented in `SECURITY.md`; no change was made in this WO.

---

## 4. UI / UX

- **Landing (AUD-010, P1).** Header and hero now carry `Try Demo — No API Key Required` → `/PKPilot0025/app/?mode=mock`. The hero secondary link to the docs was replaced by the demo CTA; docs remain in the nav.
- **First run (AUD-011, P1).** Onboarding step 1 presents the choice: *Try Demo Without API Key* (`data-testid="onboarding-start-demo"`) or *Connect AI Provider*.
- **Mock chrome.** A status banner (`MOCK MODE — Simulated model, real runtime.`), a scenario bar (selector, sample prompt, export, reset) and a mode chip in the header.
- **Inspector (AUD-004, P1).** Execution mode is the first metric; tokens read `SIMULATED`; the graph tab separates *Simulated delay* from *Real runtime time*; the state snapshot includes `mode`/`mock`.
- **Layout defects fixed.** The mock bar was a row-flex sibling of the chat panel and its buttons could sit under the inspector (AUD-016, P2); on mobile the actions were clipped. The bar now lives in a column container and stacks below 900 px (evidence `bna02-11-mobile-mock.png`).
- **Landing brand (AUD-017, P2).** The Rúna/HD²LAB lockup overlapped because its column layout was defined only in `app.css`, which the landing entry does not import. The rules moved to `base.css`.
- **Synthetic chart removed (AUD-018, P2).** The performance dashboard drew twelve latency points computed as `p50 × (0.8 + …)`. That is invented data and contradicted the project rule; the chart was removed and replaced with a statement that only P50/P95 are measured.

---

## 5. Deployment

- `vite.config.ts` sets `base: '/PKPilot0025/'`; the built `dist/app/index.html` resolves `/PKPilot0025/icons/...` and `/PKPilot0025/assets/...` correctly (verified in the build output).
- The repository now exists as a public, empty repository, so the WO-BNA-01 release blocker is resolved and WO-BNA-02 may push.
- `.github/workflows/pages.yml` deploys on push to `beta` and `main` (AUD-025, open) and does not run the browser E2E suite (AUD-026, open). Both are recorded rather than silently changed; the WO asks for evidence, not for CI redesign.

---

## 6. Findings that remain open

| ID | Severity | Item | Why it is left open |
| --- | --- | --- | --- |
| AUD-019 | P3 | Toast timers restart whenever a new toast is added | Cosmetic; changing the timer model touches every toast consumer. Recorded in `KNOWN_LIMITATIONS.md`. |
| AUD-020 | P3 | Inspector tool trace is session-cumulative | It is the checkpointed state by design; removing history would break resume evidence. Documented in `MOCK_MODE_SPEC.md`. |
| AUD-025 | P2 | Pages deploys from `beta` too | Kept during beta verification; the release report states the post-merge action. |
| AUD-026 | P3 | CI does not run Playwright | Needs browser installation on the runner; out of scope for this WO, recommended in the release report. |

---

## 7. Verification of the fixes

| Suite | Result |
| --- | --- |
| `tests/integration/mock-mode.test.ts` | 17 tests — library, resolution, M01–M12, turn reset |
| `tests/integration/mode-isolation.test.ts` | 6 tests — graph/state/tool parity, credential isolation, demo reset |
| `tests/integration/graph.test.ts` | 10 tests (2 new regressions) |
| `tests/e2e/mock-mode.spec.ts` | 16/16 PASS in Chromium (12 scenarios + boot, switch guard, reset, landing CTA) |
| Full unit/integration | see `docs/qa/vitest-results.json` |
| Real Mode regression | 30/30 E2E PASS, real-LLM 3/3 PASS |

Nothing in this report is counted as verified unless a test or an artifact listed above produced it.
