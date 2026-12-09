# QA report

Full detail: root `QA_REPORT.md`, machine-readable evidence in `docs/qa/`, and the
QA dashboard at `/PKPilot0025/qa/`.

## Summary

| | |
| --- | --- |
| Checks | 29 |
| PASS | 26 |
| FAIL | 0 |
| BLOCKED | 3 (Firefox, WebKit, Pages deployment) |

## Suites

| Suite | Result | Artifact |
| --- | --- | --- |
| Vitest 3.2.7 | 76/76 | `docs/qa/vitest-results.json` |
| Playwright 1.56 Chromium | 37 pass, 2 skipped | `docs/qa/playwright-results.json` |
| Visual | 38 stable | `tests/e2e/visual.spec.ts-snapshots/` |
| axe-core 4.11 | 6/6 pages | `docs/qa/a11y-*.json` |
| Static | 6/6 | `docs/qa/static-analysis.json` |
| Diagrams | 10/10 rendered | `docs/qa/diagrams.json` |
| Charts | 10/10 extracted | `docs/qa/charts.json` |

## Coverage by risk

| Risk | Tests |
| --- | --- |
| Key leakage | SEC-UI-02, redaction unit, secret scan |
| XSS | SEC-UI-01, Markdown unit tests |
| Prompt injection | S18 |
| SSRF / private hosts | HTTP policy unit tests |
| ZIP traversal / bomb | storage unit tests |
| Duplicate tool after reload | S10 |
| Multi-tab conflict | SEC-UI-03 |
| Corrupt checkpoint | REL-UI-02, checkpointer unit |
| Provider failures | S12, S13, S14, 15 provider tests |
| Tool failure recovery | S15, graph unit |
| Iteration / loop abuse | S16, graph unit |
| Accessibility | 6 pages axe |
| Responsive layout | 6 viewports × 2 themes × 3 locales |
| Offline shell | PWA-01 |

## Not covered / blocked

- Firefox and WebKit end-to-end (host libraries).
- Live GitHub Pages smoke (repository missing).
- A long-running soak (>30 tasks) and low-end device profiling.
- Real model beyond three tasks.
- Screen-reader manual pass; only automated axe checks.

## Reproduce

See `DEVELOPER_GUIDE.md` → Scripts. A passing local run requires the production
build and the mock provider; Playwright's config starts both.
