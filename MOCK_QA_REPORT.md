# Mock Mode QA Report — WO-BNA-02

**Rúna (PKPilot0025) · beta @ abfa7d4 + WO-BNA-02 · 2026-12-10**

Scope: the 12-scenario Mock Mode, mode isolation, execution parity, regression of Real Mode, benchmark, and the evidence artifacts behind every claim. Everything below was produced in this work order; nothing is carried over from WO-BNA-01 except where explicitly labelled.

---

## 1. Result summary

| Gate | Result | Evidence |
| --- | --- | --- |
| TypeScript | PASS | `npm run typecheck` |
| Lint | PASS | `npx eslint .` |
| Unit + integration | PASS — see §2 | `docs/qa/vitest-results.json` |
| Mock Mode E2E (M01–M12 + UI) | **16/16 PASS** in Chromium | `docs/qa/playwright-mock.json`, `docs/qa/mock-scenarios.json` |
| Real Mode regression E2E | **30/30 PASS** (agent + quality) | `docs/qa/playwright-results.json` |
| Visual regression | 7/7 PASS after intentional baseline refresh | `tests/e2e/visual.spec.ts-snapshots/` |
| Real LLM multi-step tool calling | **3/3 PASS** (live endpoint) | `docs/qa/real-llm.json` |
| Real LLM workspace write/read | PASS | `docs/qa/real-llm-workspace.json` |
| Mock benchmark | 18/18 measured runs | `docs/benchmarks/benchmark_mock.json` |
| External requests in Mock Mode | **0** | network guard in `tests/e2e/mock-mode.spec.ts`; fetch spy in unit tests |

Simulated-model PASS is never counted as real-LLM PASS. The Real LLM row above came from `text.pollinations.ai/openai` with a real model choosing and executing tools.

---

## 2. Mock Mode test matrix

### 2.1 Scenario library and adapter (`tests/integration/mock-mode.test.ts`, 17 tests)

| Test | What it proves |
| --- | --- |
| library ships 12 scenarios M01–M12 | ids, three locales, sample prompts |
| every sample prompt resolves to its own scenario | deterministic selection |
| unrelated prompt is unsupported | no accidental match |
| M01 no tool call | one agent node, streamed answer |
| M02 calculator | trace `[calculator]`, answer contains `1484` and the tool JSON |
| M03 CSV | `[read, csv_analyze, csv_analyze]`, `Rows: 12`, `2026-12: 6288000` |
| M04 chart | `[read, csv_analyze, create_chart]`, SVG + JSON exist under `charts/` |
| M05 JSON | get → `runa-demo`, length → `Length: 3` |
| M06 document | file `notes/brief-summary.md` written with the real content |
| M07 chain | three tools; search finds `notes/summary.md` |
| M08 approval (approve) | pause, pending approval, file written only after approval |
| M08 denial | tool `permission_denied`, file unchanged |
| M09 external HTTP | tool error `permission_denied`, fetch spy not called |
| M10 checkpoint | two tools, checkpoint id present |
| M12 limit | status `max_iterations`, every dropped call answered |
| turn after limit | second turn still runs tools |
| unsupported prompt | guidance lists scenarios, zero tool calls |

### 2.2 Isolation and parity (`tests/integration/mode-isolation.test.ts`, 6 tests)

| Test | What it proves |
| --- | --- |
| same compiled graph | identical node set `__start__/agent/approval/tools/limit/__end__`, identical edges, six state channels |
| one tool registry | 11 tools in both modes |
| mock adapter has no provider input | no `fetchImpl`, no `getApiKey`; the real branch's key reader is not called at construction |
| checkpoints per thread | two threads through one graph read back their own messages |
| demo reset isol | real workspace file and session survive; demo re-seeded; scratch file removed; new thread id |
| seed datasets | five files exist and are non-empty |

### 2.3 Browser E2E (`tests/e2e/mock-mode.spec.ts`, 16 tests, Chromium)

Boot, M01–M12, mode-switch guard, demo reset, landing CTA. Details and durations: `docs/qa/mock-scenarios.json`.

| ID | Status | Duration |
| --- | --- | --- |
| BNA08-UI (boot) | PASS | 1,084 ms |
| M01 | PASS | 2,804 ms |
| M02 | PASS | 1,842 ms |
| M03 | PASS | 2,977 ms |
| M04 | PASS | 3,582 ms |
| M05 | PASS | 2,646 ms |
| M06 | PASS | 3,652 ms |
| M07 | PASS | 4,089 ms |
| M08 | PASS | 3,117 ms |
| M09 | PASS | 1,738 ms |
| M10 | PASS | 5,536 ms |
| M11 | PASS | 1,021 ms |
| M12 | PASS | 1,570 ms |
| BNA08-SWITCH | PASS | 1,531 ms |
| BNA08-RESET | PASS | 3,813 ms |
| BNA08-CTA | PASS | 947 ms |

Durations include demo reset and UI settling; they are not pure scenario times.

---

## 3. Mode isolation checks

| Check | Method | Result |
| --- | --- | --- |
| Mock never reads provider credentials | factory signature + test asserting no key reader on the adapter | PASS |
| Mock makes 0 external LLM calls | `page.on('request')` guard for `/v1/chat/completions` and `/v1/models` | PASS |
| Mock makes 0 external tool calls | fetch spy + network guard for `httpbin.org` | PASS |
| Real workspace preserved on demo reset | integration test with a real workspace in the same IndexedDB | PASS |
| No cross-mode checkpoint mixing | per-thread `getState` assertions | PASS |
| In-flight mode switch | dialog, cancel-first, mode changes only after the run stops | PASS |
| Real provider config preserved | switching modes only writes `settings.mode`; provider list/key untouched | PASS (code) + manual |
| No automatic Mock fallback on Real error | `handleSend` has no fallback path; error kinds surface | PASS (code review) |

---

## 4. Real Mode regression

| Suite | Result |
| --- | --- |
| `tests/e2e/agent.spec.ts` + `quality.spec.ts` | 30/30 PASS |
| `tests/e2e/visual.spec.ts` | 7/7 PASS (baselines refreshed only for the header mode chip, the mock bar in mock-only capture, the landing demo CTA and the brand-lockup fix) |
| `tests/integration/graph.test.ts` | 10/10 PASS, including the two new regressions |
| Real LLM REAL-01/02/03 | PASS — calculator 1484, datetime 2027-01-24, workspace write/read |
| Real LLM workspace | PASS — `notes/real.txt` written and read by a live model |

The visual baseline refresh was reviewed image by image: the only differences are the new mode chip, the demo CTA and the corrected brand lockup.

---

## 5. Benchmark (runtime, not intelligence)

`scripts/benchmark-mock.mjs` — production build, Mock Mode, 1 warm-up + 3 measured runs × 6 scenarios (M01, M02, M03, M04, M07, M12), Chromium 158 headless, 1440×900.

| Metric | n | P50 | P95 | Max |
| --- | --- | --- | --- | --- |
| Total run (inspector latency) | 18 | 2,000 ms | 2,730 ms | 2,750 ms |
| Simulated streaming delay | 18 | 1,940 ms | 2,650 ms | 2,670 ms |
| **Real runtime** (total − simulated) | 18 | **60 ms** | **80 ms** | 90 ms |
| Tool execution (per tool call) | 45 | 0 ms | 6 ms | 16 ms |
| Checkpoint save | 18 | 2 ms | 7 ms | 9 ms |
| JS heap after run | 18 | 14 MB | 14 MB | 14 MB |

Raw rows: `docs/benchmarks/benchmark_mock.json` (`rows[]`). Success 18/18.

**Reading rules.** The model is simulated, so these numbers describe graph overhead, state transitions, tool execution, checkpoint writes and memory. They must not be mixed into an LLM score. The real-runtime column is the only one comparable to Real Mode runtime overhead; simulated delay is an intentional UX device and is tagged as such.

---

## 6. Evidence artifacts

| Artifact | Path |
| --- | --- |
| Audit findings (26) | `CODE_AUDIT_FINDINGS.json` |
| Audit report | `CODE_AUDIT_REPORT.md` |
| Parity proof | `EXECUTION_PARITY_REPORT.md` |
| Mock Mode spec | `MOCK_MODE_SPEC.md` |
| Scenario library | `src/agent/mock/MOCK_SCENARIO_LIBRARY.json` |
| Mock E2E JSON | `docs/qa/playwright-mock.json` |
| Scenario matrix | `docs/qa/mock-scenarios.json` |
| Benchmark raw | `docs/benchmarks/benchmark_mock.json` |
| Dashboard data | `docs/qa/mock-mode.json` → `src/data/qa.json` (`mock`) |
| Screenshots (11) | `docs/screenshots/bna02-*.png` and `/workspace/downloads/pkpilot0025-bna-02/` |

Screenshots: landing demo CTA, mock boot, M02 tool trace, M04 chart, M07 workspace write, M09 blocked external, M12 iteration limit, M08 approval, checkpoint with simulated tokens, mode-switch guard, mobile mock view.

---

## 7. Known gaps (not counted as PASS)

- Firefox and WebKit E2E remain BLOCKED by missing host libraries in this container (pre-existing).
- CI does not run Playwright (AUD-026).
- A full reload mid-run + Resume is covered by the existing S10/reliability suite in Real Mode and by the approval-pause checkpoint in Mock Mode; a dedicated Mock reload test is not added, so it is not claimed.
- Mock answers are written prose that quotes real tool output; they are not an intelligence measurement.
