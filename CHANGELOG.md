# Changelog

All notable changes to Rúna (PKPilot0025).

## [0.2.0] — 2026-12-10

Work order **WO-BNA-02 — Source Code Audit & Mock Mode**.

### Added

- **Mock Mode** — a keyless demo on the real runtime. `MockLLMAdapter` swaps in at
  the provider boundary (`src/agent/modelFactory.ts`) only; the graph, state
  schema, 11-tool registry, IndexedDB workspace, checkpointer, event stream and
  inspector are shared with Real Mode (`EXECUTION_PARITY_REPORT.md`).
- **Scenario library M01–M12** (`src/agent/mock/MOCK_SCENARIO_LIBRARY.json`) with
  EN/KO/JA prompts and real tool execution for every step; unsupported prompts get
  the scenario list, never a fabricated answer.
- **Demo workspace isolation** — `demo_` workspace/session ids, `demo_thread_*`
  checkpoint threads, seeded datasets, Reset that touches only demo records, ZIP
  export.
- **Mode UI** — header chip, `MOCK MODE — Simulated model, real runtime.` banner,
  scenario bar (selector, sample prompt, export, reset), first-run choice, demo
  welcome copy, `?mode=mock` entry, landing `Try Demo — No API Key Required`.
- **Inspector** — execution mode, `SIMULATED` tokens, simulated delay vs real
  runtime time, active scenario; trace export records the mode.
- **Evidence** — `CODE_AUDIT_REPORT.md` (26 findings), `CODE_AUDIT_FINDINGS.json`,
  `MOCK_MODE_SPEC.md`, `MOCK_QA_REPORT.md`, `docs/qa/mock-scenarios.json`,
  `docs/benchmarks/benchmark_mock.json`, 11 screenshots.

### Fixed

- Iteration-limit node now answers every dropped `tool_call` (invalid provider
  history, AUD-005).
- Iteration counter resets per turn, so a session that hit the limit can use tools
  again (AUD-006).
- A run stopped at the limit is reported as `max_iterations`, not `completed`
  (AUD-007).
- Replacing the runtime (mode/workspace/session switch) cancels an in-flight run
  (AUD-008).
- Mock Mode blocks `http_request` at execution time with no approval prompt and no
  fetch (AUD-009).
- Loop-abuse hash is stable for nested arguments (AUD-015).
- Landing brand lockup, mobile mock-bar overflow, and a synthetic latency chart on
  the performance dashboard (AUD-016–018).
- The Engineering dashboard no longer reports the deployment from hard-coded text
  written before the repository existed. The Verdict inputs row, the Deployment
  smoke test and the Conclusion verdict read `docs/qa/live-smoke.json` through
  `src/data/live-smoke.json` (written by `npm run data`), so they show the live
  200s, the 404 route, the recorded workflow run and the BLOCKED checks that
  actually remain (Firefox/WebKit host limits) — the verdict title and body can no
  longer disagree. The Workspace / checkpoint persistence gate resolves its check
  by title instead of by id, so it reports the recorded PASS rather than N/A.

### Changed

- Version 0.2.0. Release manifest lists the new work-order artifacts.

## [0.1.0] — 2026-12-10

First release candidate. Built in one work order (WO-BNA-01 + §13–§32) and
verified locally on Chromium.

### Added

- **Agent runtime** — official `@langchain/langgraph` 1.7.7 `StateGraph` with a
  conditional edge, iterative tool loop, streaming, iteration cap, cancellation,
  tool-failure recovery, loop-abuse guard, execution trace and human approval.
- **Provider** — OpenAI-compatible `BaseChatModel` with SSE streaming, buffered
  tool calls, usage, model listing, capability probe, readiness states and typed
  errors (authentication, model, CORS, network, rate limit, capability, timeout,
  mixed content, server, storage, ZIP, path, permission, checkpoint).
- **Tools** — 11 built-ins: calculator, datetime, text, JSON, CSV, workspace
  list/read/write/search, HTTP, chart. Zod schemas in and out; no `eval`.
- **Workspace** — IndexedDB files and folders, upload/download, drag & drop,
  search, rename/delete, ZIP export/import, full data archive, storage estimate.
- **Checkpointer** — contract-compliant `BaseCheckpointSaver` over IndexedDB;
  reload restore, mid-run resume without duplicate tools, corrupt-checkpoint
  recovery.
- **UI** — HD2Lab navy/lavender design, resizable three panels, live graph,
  timeline, tool trace, state and checkpoint inspector, mobile drawers,
  dark/light/system, EN/KO/JA, onboarding, tutorial, eight samples.
- **Product pages** — landing, app, documentation (15), engineering dashboard
  (12 tabs), QA dashboard, benchmark dashboard, branded 404, PWA shell.
- **Visual engineering** — 10 Mermaid diagrams (SVG + PNG), 10 data-driven chart
  SVGs, 14 real screenshots, evidence traceability.
- **QA** — 76 unit/integration, 19 scenarios, 12 quality tests, 7 visual tests
  (38 baselines), static gate, real-model evidence, browser matrix.
- **Release** — `RELEASE_MANIFEST.json` with SHA-256, `integration_manifest.json`,
  ZIP package, Pages workflow, MIT license.

### Changed during development

- Approval moved from dynamic `interrupt()` to the browser-safe
  `interruptAfter` breakpoint.
- API key is read per request; changing it no longer rebuilds the runtime.
- `--dim` token raised in both themes to meet WCAG AA; axe 6/6 pages.
- Session row restructured to remove nested interactive controls.
- ZIP creation copies bytes into the caller's realm (fflate `instanceof`).

### Known at release

- GitHub Pages deployment, live smoke and tag are pending repository creation.
- Firefox/WebKit E2E blocked by host libraries.
- Real-model benchmark limited to three tasks on an anonymous endpoint.

See `KNOWN_LIMITATIONS.md`.
