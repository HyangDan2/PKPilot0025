# Changelog

All notable changes to Rúna (PKPilot0025).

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
