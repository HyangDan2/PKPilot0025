# Closure report — WO-BNA-01 / PKPilot0025

**Product:** Rúna (PKPilot0025) · **Version:** 0.1.0 · **Branch:** beta
**Date:** 2026-12-10 · **Author:** HD2Lab

## 1. Verdict

**BLOCKED — release candidate complete locally, publication pending.**

- Functional implementation: **complete**.
- Local QA: **26 PASS, 0 FAIL, 3 BLOCKED**.
- Local production bundle: PASS under `/PKPilot0025/`.
- Remote publication: **not performed** (`HyangDan2/PKPilot0025` does not exist).
- Firefox/WebKit: **host-blocked**, evidence recorded, not counted as PASS.

## 2. Requirement status

| Requirement | Status | Evidence |
| --- | --- | --- |
| BNA-01 Browser compatibility first | PASS (Chromium 15/15) | `docs/qa/bna-01-browser-compatibility.json` |
| BNA-02 Single LangGraph runtime | PASS | `docs/qa/playwright-results.json`, graph tests |
| BNA-03 OpenAI-compatible provider | PASS | provider tests, S12–S14 |
| BNA-04 11 tools + permission policy | PASS | tool tests, S17 |
| BNA-05 Workspace + checkpointer | PASS | storage/checkpointer tests, S09/S10/S19 |
| BNA-06 HD2Lab UI + responsive + i18n | PASS | 38 visual baselines, 6 a11y pages |
| BNA-07 Security and reliability | PASS | SEC-UI-01..03, S18, unit tests |
| QA-01 Static analysis | PASS | `docs/qa/static-analysis.json` |
| QA-02 Unit/integration | PASS 76/76 | `docs/qa/vitest-results.json` |
| QA-03 E2E | PASS 37 (+2 real skipped) | `docs/qa/playwright-results.json` |
| QA-04 Browser matrix | BLOCKED (Firefox/WebKit) | attempt logs |
| QA-05 Real LLM | PASS 3/3 | `docs/qa/real-llm*.json` |
| QA-06 Benchmark | PASS 30/30 | `docs/benchmarks/benchmark_browser.json` |
| QA-07 Deployment + smoke | BLOCKED | local smoke only |
| §13–§32 productization | PASS | landing, PWA, samples, tutorial, i18n, dashboards, diagrams, charts, docs |

## 3. Deliverables

**Root:** `README.md`, `ARCHITECTURE.md`, `USER_GUIDE.md`, `DEVELOPER_GUIDE.md`,
`SECURITY.md`, `QA_REPORT.md`, `ENGINEERING_REPORT.md`, `KNOWN_LIMITATIONS.md`,
`CLOSURE_REPORT.md`, `CHANGELOG.md`, `LICENSE`, `RELEASE_MANIFEST.json`,
`integration_manifest.json`, release ZIP.

**docs/ (15):** product overview, architecture, design system, agent runtime,
tool guide, provider integration, workspace/persistence, security, user manual,
developer manual, deployment, performance report, benchmark report, QA report,
closure report.

**Evidence:** `docs/qa/` (static, vitest, playwright, compatibility, accessibility,
diagrams, charts, real LLM, smoke), `docs/benchmarks/`, `docs/diagrams/` (.mmd +
.svg), `docs/screenshots/` (14), `docs/charts/` (10 SVG).

**Code:** 55 TypeScript modules, 11 tools, 24 dependencies, 6 HTML entries.

## 4. Key numbers

- Unit + integration: **76/76**
- E2E: **37 pass**, 2 real-provider specs skipped by default; scenarios S01–S19 **19/19**
- Visual: **38** baselines (6 viewports × 2 themes × 3 locales + landing)
- Fixture benchmark: **30/30**, P50 **158 ms**, P95 **200 ms**
- TTFT P50 **31 ms**; checkpoint save **2 ms**, restore **16 ms**
- Initial app JS **426.8 KB gzip**; all JS+CSS **539.1 KB gzip**
- Real model: agent **3/3**, pure LLM **2/3** (tool-required task fails by design)
- Accessibility: **6/6** pages, 0 serious/critical

## 5. Blockers and what unblocks them

| Blocker | Why | Unblock |
| --- | --- | --- |
| No remote repository | `HyangDan2/PKPilot0025` absent; owner action required | Create repo, grant write access, push `beta`, enable Pages |
| Firefox E2E | No GTK in container (`libmozgtk.so`) | Run on host with GTK 3 |
| WebKit E2E | WebKit revision mismatch; `newPage` closes | Install matching build on supported host |
| S20 live smoke / tag | Depends on deployment | Run `scripts/smoke-deployed.mjs <url>` after Pages is live, then tag `v0.1.0` |

## 6. Handover

1. Create `HyangDan2/PKPilot0025` (public, MIT) and push `beta`.
2. Enable GitHub Pages → Source: GitHub Actions; the workflow is committed.
3. After deployment, run the deployed smoke test and record its output in
   `docs/qa/deployed-smoke.json`.
4. Run `node scripts/build-data.mjs && node scripts/build-release.mjs` and commit
   the stamped data.
5. Tag `v0.1.0` with the release ZIP and manifest hashes.
6. On a desktop host, run `npx playwright test` for Firefox/WebKit and replace the
   three BLOCKED rows if they pass.

No credentials, user data or private endpoints are included in this package.
