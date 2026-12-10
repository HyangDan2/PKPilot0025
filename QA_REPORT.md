# QA report — Rúna v0.1.0

Generated 2026-12-10 (Asia/Seoul). Machine-readable evidence is in `docs/qa/`
and rendered at `/PKPilot0025/qa/`.

## Verdict

| | |
| --- | --- |
| Checks recorded | **29** |
| PASS | **26** |
| FAIL | **0** |
| BLOCKED | **3** — Firefox, WebKit, GitHub Pages deployment |
| Release status | **BLOCKED** until the three blocked items are resolved or formally waived |

A BLOCKED item is never counted as PASS. The application itself passed every
executable gate in Chromium; the remaining blocks are environment/remote
conditions, not unfinished product work.

## Test counts

| Suite | Result |
| --- | --- |
| Unit + integration (Vitest 3.2.7) | **76 / 76 PASS** — 27 files |
| Playwright E2E (Chromium 158) | **37 PASS**, 2 real-provider specs skipped by default |
| Agent scenarios S01–S19 | **19 / 19 PASS** |
| Visual regression | **38 / 38** baselines stable |
| Accessibility (axe-core 4.11, WCAG 2.1 A/AA) | **6 / 6** pages, 0 serious/critical |
| Static analysis | 6 / 6 PASS (typecheck, lint, runtime audit, build, secret scan, bundle scan) |
| Real LLM | **3 / 3** tool tasks PASS |

## Requirement traceability

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| BNA-01 | Official LangGraph.js in Vite/React/TS; compatibility before build | PASS — 15/15 spike checks | `docs/qa/bna-01-browser-compatibility.json` |
| BNA-02 | Single graph runtime, streaming, iterative tools, limit, cancel, recovery, trace, approval | PASS | S01–S18, `tests/integration/graph.test.ts` |
| BNA-03 | OpenAI-compatible provider, listing, probe, readiness, 8 error classes | PASS | 15 provider tests, S12–S14 |
| BNA-04 | 11 tools with schemas and permission policy, no eval | PASS | 18 tool tests, S17 |
| BNA-05 | IndexedDB workspace + contract checkpointer, ZIP, recovery | PASS | 13 storage + 6 checkpointer tests, S09/S10/S19 |
| BNA-06 | HD2Lab UI, 3 panels, inspector, mobile, themes, locales | PASS | 38 visual baselines, 6 a11y pages |
| BNA-07 | Key in memory, masking, XSS, injection, multi-tab | PASS | SEC-UI-01..03, S18, unit security tests |
| QA-01 | Static analysis | PASS | `docs/qa/static-analysis.json` |
| QA-02 | Unit + integration | PASS | `docs/qa/vitest-results.json` |
| QA-03 | Playwright E2E | PASS | `docs/qa/playwright-results.json` |
| QA-04 | Browser matrix | **PARTIAL/BLOCKED** | Chromium PASS; Firefox/WebKit host-blocked |
| QA-05 | Real LLM verification | **PASS** | `docs/qa/real-llm.json`, `real-llm-workspace.json` |
| QA-06 | Benchmarks | PASS | `docs/benchmarks/benchmark_browser.json` |
| QA-07 | GitHub Pages deployment + live smoke | **BLOCKED** | `docs/qa/local-smoke.json` (local only) |

## Static analysis

| Check | Result |
| --- | --- |
| `tsc --noEmit` | 0 errors |
| ESLint (typescript-eslint, `no-eval`, `no-new-func`) | 0 errors, 0 warnings, 85 files |
| `npm audit --omit=dev` | 0 vulnerabilities |
| Full audit (dev tooling) | 1 moderate + 2 critical advisories in Vitest UI / `@vitest/mocker` / tinypool; **dev-only**, UI server never runs in CI — recorded as INFO |
| Production build | PASS, 10–14 s, 40 files / 4.1 MB |
| Secret scan (`dist`, `docs`, `public`, `src`) | 0 findings |
| Bundle scan | no `node:` specifiers, no `async_hooks` in 10 JS chunks |

## Agent scenarios

| ID | Scenario | Result |
| --- | --- | --- |
| S01 | Plain conversation, streaming, TTFT | PASS |
| S02 | Single tool call (calculator) | PASS |
| S03 | Two tool calls in one assistant turn | PASS |
| S04 | Tool result used in the next decision | PASS |
| S05 | CSV sample → csv_analyze → chart artifact | PASS |
| S06 | Read → write → search multi-step | PASS |
| S07 | Overwrite approval, approve path | PASS |
| S08 | Multi-turn context | PASS |
| S09 | Reload restores conversation | PASS |
| S10 | Reload mid-run resumes without repeating the tool | PASS |
| S11 | Stop cancels the run | PASS |
| S12 | Invalid key → authentication | PASS |
| S13 | No-CORS endpoint → cors | PASS |
| S14 | 504 → provider_timeout | PASS |
| S15 | Tool failure returned to the agent | PASS |
| S16 | Iteration limit | PASS |
| S17 | Approval deny blocks overwrite and HTTP | PASS |
| S18 | Prompt injection cannot approve | PASS |
| S19 | ZIP export/import round-trip | PASS |
| S20 | Deployed Pages smoke test | **BLOCKED** — no repository |

## Real provider (QA-05)

Endpoint: `https://text.pollinations.ai/openai`, model `openai`, anonymous tier,
no credential. Chromium, production build, official LangGraph runtime.

| Task | Result | Duration |
| --- | --- | --- |
| Calculator `(1280×1.15)+sqrt(144)` | PASS — tool call, answer **1484** | 49 s |
| Datetime +45 days from 2026-12-10 | PASS — tool call, **2027-01-24** | 90 s |
| Workspace write + read `notes/real.txt` | PASS — two tool calls, content verified | 93 s |

The durations include the anonymous queue and are not a latency benchmark. In the
first combined run the workspace task exceeded a 120 s test wait; it was re-run
with a 220 s wait on the same endpoint and passed. Both evidence files are kept.

Comparison with the same model called **without tools** (3 tasks): pure LLM 2/3.
It computed the arithmetic and the date but could not create a file — a
capability gap, not a reasoning failure.

## Browser matrix

| Browser | Result | Reason |
| --- | --- | --- |
| Chromium 158 headless | PASS — 18 agent + 12 quality + 7 visual tests | Desktop 1440×900, mobile 390×844 |
| Firefox 1495 | BLOCKED | `XPCOMGlueLoad error … libmozgtk.so` — no GTK host libraries in the QA container |
| WebKit 2388 | BLOCKED | Playwright 1.56 expects the special 2092 build; `newPage` closes immediately |

Neither block is a product defect, but neither is a PASS.

## Performance (fixture pipeline)

| Metric | Value |
| --- | --- |
| 30-task success | 30/30 |
| Task latency P50 / P95 | 158 ms / 200 ms |
| TTFT P50 / P95 | 31 ms / 36 ms |
| Tool execution P50 / P95 | 1 ms / 4 ms |
| Checkpoint save / restore | 2 ms / 16 ms (full reload wall 154 ms) |
| First contentful paint | 112 ms |
| JS heap after the run | 29.75 MB |
| Initial app JS (gzip) | 426.8 KB |
| All JS + CSS (gzip) | 539.1 KB |

## Security and reliability

| Check | Result |
| --- | --- |
| SEC-UI-01 model HTML / script / javascript: link | PASS — none executed |
| SEC-UI-02 key in localStorage, all IndexedDB stores, trace export | PASS — 0 occurrences |
| SEC-UI-03 second tab | PASS — read-only badge, composer disabled |
| REL-UI-01 HTTP 500 then retry | PASS |
| REL-UI-02 corrupt checkpoint | PASS — recovery card, new session works |
| PWA-01 offline shell | PASS |
| Unit: ZIP traversal, proto pollution, private hosts, mixed content, loop abuse | PASS |

## Deployment

Local production build under `/PKPilot0025/`: landing, app, docs, report, qa and
benchmark return 200; unknown path returns the branded 404. A local smoke record
is in `docs/qa/local-smoke.json`.

GitHub Pages, the live S20 smoke test and the `v0.1.0` tag require
`HyangDan2/PKPilot0025` to exist with write access. They are **BLOCKED**, not
done.

## What would change the verdict

1. Create the remote repository and enable Pages → run S20 → QA-07 PASS.
2. Run Firefox/WebKit on a host with GTK/WebKit libraries → QA-04 PASS.
3. Re-run `npm run data` and `scripts/build-release.mjs` to update the
   dashboards and manifest with those results.


## WO-BNA-02 update (2026-12-10)

This qa predates the audit and Mock Mode work. The current numbers and evidence are:

- Audit: `CODE_AUDIT_REPORT.md` / `CODE_AUDIT_FINDINGS.json` (26 findings, 22 fixed, 4 open).
- Mock Mode: `MOCK_MODE_SPEC.md`, `MOCK_QA_REPORT.md`, 16/16 Chromium E2E (`docs/qa/mock-scenarios.json`).
- Parity: `EXECUTION_PARITY_REPORT.md`.
- Benchmark: `docs/benchmarks/benchmark_mock.json` (18/18 runs; P50 real runtime 60 ms excluding simulated delay).
- Dashboards: `src/data/qa.json` now carries a separated Real/Mock scorecard (`mock`).
