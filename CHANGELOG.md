# Changelog

All notable changes to Rúna (PKPilot0025).

## [Unreleased] — HD2Lab v3 theme unification & Korean build

### Added

- **Shared HD2Lab v3 theme on every route.** `public/assets/hd2lab/hd2-theme.css`
  (official sun/moon slide switch) plus the shared contract
  `localStorage['hd2-theme'] = 'light' | 'dark'`, `<html data-theme>` and a
  `hd2-theme-change` event. The landing, app, docs, engineering, QA and benchmark
  routes resolve the stored theme in an inline head script before the first paint,
  so a dark-mode user never sees a light flash. `src/theme/theme.ts` implements the
  same surface as `hd2-theme.js` (`window.HD2Theme`) for the React roots.
- **One language switch on every route.** `KO / EN / JA` control in the landing,
  app, docs and dashboard headers. The choice is stored in `localStorage['hd2-locale']`
  and mirrored into `?lang=`, so it survives reloads and can be linked directly.
- **Korean build of the public pages.** Landing, docs chrome, engineering / QA /
  benchmark dashboards, mock scenario summaries, the unsupported-prompt notice and
  page titles are localized (Korean: 해요체/합쇼체, no translationese). Technical
  evidence values and document bodies stay verbatim.

### Changed

- `src/styles/tokens.css` now declares the v3 palettes light-first (`:root` = Soft
  Iris, `[data-theme='dark']` = Navy & Lavender) and exposes the v3 alias tokens
  (`--surface`, `--border`, `--text`, `--ok-text`, …). `--accent-strong` keeps
  primary buttons at WCAG AA contrast in the light palette.
- The app header theme button is the official slide switch; the language picker is
  the shared segmented control. Both collapse gracefully on mobile.
- Brand spelling is `HD2` / `HD2Lab` everywhere (no superscript square), on the
  landing page, headers, footers, docs, dashboards and the 404 page.

### Tests

- New `tests/e2e/theme-i18n.spec.ts`: KO/EN × light/dark × 1440/390 across all five
  routes (no horizontal overflow, no console errors, `lang`/`data-theme` correct),
  theme persistence across routes, language persistence across reload and
  `?lang=ja`, and a brand-spelling check.
- Visual baselines regenerated for the new default and the shared chrome.

## [0.3.0] — 2026-12-10

Work order **WO-BNA-HF01 — Stabilisation & UX** (+ ADDENDUM **FIX-07 — Workspace
Lock Lifecycle & Read-Only Recovery**). Baseline: `beta` fast-forwarded to `main`
(`cd7f941`).

### Fixed

- **Run-scoped duplicate tool guard (UAT-02).** The loop guard counted the whole
  session's tool trace, so the third execution of the same scenario in one session
  was refused as “identical tool call repeated” while the run still reported
  `completed`. `AgentState` now carries a `turnId` (opened by `send()`, kept across
  an approval resume, derived from the conversation when the graph is driven
  directly) and the guard counts only the current turn, plus a tool-call-id check.
- **Readiness contract.** `useAgentRuntime` reports `initializing → ready / failed`;
  a failed checkpoint restore never reports ready, blocks sends, and recovers only
  through an explicit retry or a new session (fail-closed).
- **Lifecycle edges.** `cancelling` state; a fast double-click on Send can no longer
  land on Stop and cancel the run; a mode switch waits for the run to stop and
  refuses the switch instead of switching anyway; completion is reported only after
  the final checkpoint is durable; background session writes cannot raise in a
  read-only tab; one session is created per workspace on boot.
- **Control bar layout (UAT-01).** CSS container queries on the chat column
  (≥720 / 480–719 / <480), icon-only actions, an accessible overflow menu
  (Escape/ArrowDown, `role="menu"`), tooltips, `min-width: 0` tracks, chevron over
  reserved padding, and no two-row growth. Sidebar resize now persists the width the
  drag ended on.
- **Workspace lock (FIX-07).** The `ifAvailable` single attempt is replaced by a real
  lifecycle (`ACQUIRING → HELD → CONTENDED → REACQUIRING → …`, plus `UNSUPPORTED`,
  `RELEASED`, `ERROR`) with one queued Web Lock request, automatic hand-over without
  a reload, a manual retry, lock status detail, stale-callback defence and release
  after the runtime stops. Writes are refused until the tab owns the workspace, and
  the gate is enforced in `workspaceStore` itself (`src/storage/writePolicy.ts`), not
  only in the UI.

### Added

- **Workspace file viewer (UAT-03)** — Chat ↔ File tabs; read-only renderers for
  text/log, Markdown (highlighted), JSON (formatted), CSV/TSV (table), PNG/JPG/WEBP
  (image), SVG (sanitized, scripts and external references stripped), PDF (browser
  preview + download) and everything else (metadata + download); copy, download,
  size/path/modified metadata, preview limit, empty/missing/error states, object-URL
  cleanup and a fresh IndexedDB read on every open.
- **Lock UI** — banner naming the cause for a contended/unprotected workspace, retry,
  a status detail panel (lock name, owner, recent transitions) and a toast when the
  workspace is handed back automatically.
- **QA** — `tests/e2e/hf01-runtime.spec.ts` (HF01-T01…T09),
  `hf01-viewer.spec.ts` (T10…T15), `hf01-responsive.spec.ts` (T16…T19),
  `hf01-lock.spec.ts` (LOCK-01…LOCK-14), `tests/integration/hf01-turns.test.ts`,
  `scripts/hf01-repro.mjs`, `scripts/hf01-evidence.mjs`, `scripts/hf01-results.mjs`;
  `docs/qa/hf01-results.json`, `UAT_REPRODUCTION_REPORT.md`, `ROOT_CAUSE_REPORT.md`,
  `HF01_QA_REPORT.md`, 14 screenshots in `docs/screenshots/hf01/`.

### Unchanged blockers

- Firefox / WebKit end-to-end runs remain **BLOCKED** in this QA environment.
- Real-LLM verification remains **BLOCKED** (no provider credentials).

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
