# Engineering report — PKPilot0025 / WO-BNA-01

**Product:** Rúna · **Version:** 0.1.0 · **Branch:** beta · **Date:** 2026-12-10

## 1. Scope

One-shot development and release of a browser-native AI agent on the official
LangGraph.js runtime, plus the §13–§32 productization addendum: brand, design
system, onboarding, i18n, landing, PWA, samples, tutorial, advanced QA,
performance budget, 30-task benchmark, 15 visual documents, evidence
traceability and a release package.

Everything except the remote publication and two host-blocked browser engines
was completed and measured. No mock is reported as a real model, and no BLOCKED
item is counted as PASS.

## 2. What was built

| Area | Delivered |
| --- | --- |
| Agent runtime | One `StateGraph`: agent → conditional → tools/approval → agent; streaming, iteration cap, cancellation, tool-failure recovery, loop abuse guard, trace, single-use approvals |
| Provider | Custom `BaseChatModel` for OpenAI-compatible endpoints: SSE parser, tool-call accumulation, usage, model listing, capability probe, 8+ typed errors, mixed-content guard, live key lookup |
| Tools | 11 tools with Zod schemas and output schemas: calculator, datetime, text, JSON, CSV, workspace list/read/write/search, HTTP, chart |
| Persistence | IndexedDB workspace (files, folders, upload/download, ZIP, full data archive), sessions, contract-compliant checkpointer, corrupt-checkpoint recovery, storage estimate |
| UI | HD2Lab navy/lavender design, resizable three panels, live graph, timeline, tool trace, state and checkpoint views, mobile drawers, dark/light/system, EN/KO/JA, onboarding (6 steps), tutorial, 8 samples |
| Product pages | Landing, app, docs (15 documents), engineering dashboard (12 tabs), QA dashboard (9 tabs), benchmark dashboard, branded 404, PWA manifest + service worker |
| Visual engineering | 10 Mermaid diagrams rendered to SVG+PNG, 12+ real screenshots, 10 data-driven chart SVGs, all served from the dashboards |
| QA | 76 unit/integration, 19 agent scenarios, 12 quality tests, 7 visual tests (38 baselines), static gate, real-LLM evidence, browser matrix |
| Release | `RELEASE_MANIFEST.json` with SHA-256 per artifact, `integration_manifest.json`, release ZIP, Pages workflow, CHANGELOG, LICENSE |

## 3. Key engineering decisions

**Browser checkpointer instead of a server.** The official LangGraph checkpointer
contract is implemented over IndexedDB. Messages remain real `BaseMessage`
instances because serialization goes through `this.serde`. The integration suite
asserts this rather than trusting JSON.

**`interruptAfter` instead of `interrupt()`.** LangGraph 1.7's dynamic interrupt
depends on `AsyncLocalStorage`, absent in browsers. The official compile-time
breakpoint plus `graph.updateState` gives the same single-use approval semantics
without a polyfill. Verified by pause → deny → resume and pause → approve →
resume tests.

**Key lookup at request time.** The model holds `getApiKey`, not a copied key.
This removed a runtime rebuild that previously raced a run when a key was entered
in Settings, and it keeps key rotation instantaneous.

**No intent router.** The model alone decides to call a tool. The mock provider
exists only in tests; production has no fallback answer.

**Fixture vs real results are separate files.** `benchmark_browser.json` is a
deterministic pipeline benchmark; `benchmark_real.json` and `real-llm*.json`
contain the live model. The dashboards label them and never average them.

**Evidence over assertion.** Every dashboard number comes from a JSON artifact
written by a test or script. Missing artifacts render as N/A, not zero.

## 4. Defects found and fixed during the build

| Defect | Cause | Fix |
| --- | --- | --- |
| Provider fetch failed as "CORS" in the browser | Native `fetch` called as an object method → `Illegal invocation` TypeError | Wrap the fetch implementation in a closure; regression covered by E2E |
| Send was dropped right after opening a sample | Runtime rebuilt asynchronously; click used a null runtime and stale draft | Queue the send until the runtime exists; `submit()` reads the live textarea; sample draft set before async work |
| Reload after streaming lost the answer | Test reloaded on streamed text before the final checkpoint | Wait for run completion; product already checkpointed correctly |
| Reload mid-run executed the tool twice? | Pending writes restored, but no resume UI | Added `interrupted` state, resume button and checkpoint-based resume; S10 asserts one write |
| First service-worker install reloaded the page | `controllerchange` fires on first claim | Reload only when a previous controller existed |
| Settings save mid-run lost messages | Key change recreated the runtime | Key read at request time; runtime deps no longer include the secret version |
| Corrupt checkpoint crashed the session silently | `loadState` rejection was unhandled | `markFailed` + recovery card + new session; REL-UI-02 |
| ZIP import rejected valid archives under jsdom | `instanceof Uint8Array` failed across realms, fflate treated bytes as a tree | Copy bytes into the caller's realm before zipping |
| Accessibility contrast failures | `--dim` token below 4.5:1 on both themes | Raised `--dim` in tokens; 6/6 pages pass axe |
| Nested interactive controls | Session row was a button containing a button; SVG `role=img` contained buttons | Restructured session row; graph SVG role=group |
| Chart labels collided | Bar width 64 px and a 9 px label at 2–3× scale | 120 px per bar, truncation, top padding |
| `interrupt` threw "outside graph" | No AsyncLocalStorage in the mock browser | See decision above |

## 5. Measured results

| Metric | Value | Artifact |
| --- | --- | --- |
| Unit + integration | 76/76 | `docs/qa/vitest-results.json` |
| E2E | 37 pass / 2 skipped | `docs/qa/playwright-results.json` |
| Fixture tasks | 30/30, P50 158 ms, P95 200 ms | `docs/benchmarks/benchmark_browser.json` |
| TTFT | P50 31 ms, P95 36 ms | same |
| Tool latency | P50 1 ms, P95 4 ms | same |
| Checkpoint | save 2 ms, restore 16 ms | same |
| FCP / heap | 112 ms / 29.75 MB | same |
| Initial app JS gzip | 426.8 KB | same |
| Real model | 3/3 tasks with tools; pure LLM 2/3 | `docs/benchmarks/benchmark_real.json` |

## 6. Release contents

- Static bundle under `/PKPilot0025/` with six public routes plus an unlinked
  `/charts/` page.
- 15 documents in `docs/`, nine root documents, `RELEASE_MANIFEST.json`,
  `integration_manifest.json`, `LICENSE`, `CHANGELOG.md`.
- 10 diagrams (`.mmd` + `.svg`), 10 chart SVGs, 14 screenshots.
- Zip release package with SHA-256 in the manifest.
- `.github/workflows/pages.yml` for GitHub Pages.

## 7. Open items

1. **Remote publication** — `HyangDan2/PKPilot0025` does not exist. No push,
   Pages deployment, live S20 smoke test or `v0.1.0` tag was performed.
2. **Firefox / WebKit** — blocked by missing GTK/WebKit host libraries. Re-run on
   a normal desktop host; the suite has no Chromium-specific selectors.
3. **Real-model coverage** — three tasks across three tools; a larger real
   benchmark should use a paid endpoint for stable latency.
4. **IndexedDB at rest** — browser storage is not encrypted; documented, with ZIP
   export as the durable path.

## 8. Conclusion

The product is complete and usable as a local release candidate. Every functional
requirement has a passing test or a recorded blocked reason with evidence. The
release gate remains BLOCKED because publication and two browser engines are
unresolved, and the report says so instead of rounding up.


## WO-BNA-02 update (2026-12-10)

This engineering predates the audit and Mock Mode work. The current numbers and evidence are:

- Audit: `CODE_AUDIT_REPORT.md` / `CODE_AUDIT_FINDINGS.json` (26 findings, 22 fixed, 4 open).
- Mock Mode: `MOCK_MODE_SPEC.md`, `MOCK_QA_REPORT.md`, 16/16 Chromium E2E (`docs/qa/mock-scenarios.json`).
- Parity: `EXECUTION_PARITY_REPORT.md`.
- Benchmark: `docs/benchmarks/benchmark_mock.json` (18/18 runs; P50 real runtime 60 ms excluding simulated delay).
- Dashboards: `src/data/qa.json` now carries a separated Real/Mock scorecard (`mock`).
