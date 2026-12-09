# Performance report

Measured on the production build in headless Chromium 158, 1440×900, served under
`/PKPilot0025/` from localhost. Raw data:
`docs/benchmarks/benchmark_browser.json`.

## Budget

| Metric | Target | Measured | Status |
| --- | --- | --- | --- |
| Initial app JS (gzip) | ≤ 1.0 MB | **426.8 KB** | PASS |
| All JS + CSS (gzip) | ≤ 1.2 MB | **539.1 KB** | PASS |
| First contentful paint | ≤ 1.5 s | **112 ms** | PASS |
| TTFT P50 (fixture) | ≤ 500 ms | **31 ms** | PASS |
| Task latency P95 (fixture) | ≤ 2 s | **200 ms** | PASS |
| Checkpoint save | ≤ 50 ms | **2 ms** | PASS |
| Checkpoint restore | ≤ 100 ms | **16 ms** | PASS |
| JS heap after 30 tasks | ≤ 150 MB | **29.75 MB** | PASS |

## Bundle

| Chunk | Gzip |
| --- | --- |
| `langgraph` (LangGraph + core) | ~304 KB |
| `app` (application) | ~81 KB |
| `base` (shared React/runtime) | ~59 KB |
| `markdown` (marked + DOMPurify + highlight) | ~29 KB |
| `main-dashboard` | ~15 KB |
| `docs` | ~2 KB |
| `landing` | ~4 KB |
| `react` | ~4 KB |
| CSS (app 7.1, dashboard 3.2, landing 1.9, base 2.4) | ~15 KB |

LangGraph is the floor for a real graph runtime; code splitting keeps the landing
page from paying for it. The app loads the runtime because it is the runtime.

## Latency

| Measure | P50 | P95 |
| --- | --- | --- |
| TTFT (send → first token) | 31 ms | 36 ms |
| Total response | 75 ms | 83 ms |
| Task end-to-end (30 tasks) | 158 ms | 200 ms |
| Tool execution (36 calls) | 1 ms | 4 ms |

These use the deterministic fixture model: they measure the graph, streaming
pipeline, tool execution, IndexedDB and React rendering, not a network model.
Real-model latency is in `docs/benchmarks/benchmark_real.json` and is dominated
by the provider queue (49–93 s on the anonymous tier).

## Persistence

| Operation | Time |
| --- | --- |
| Checkpoint save | 2 ms |
| Checkpoint restore (`getState`) | 16 ms |
| Full reload → restored conversation | 154 ms |

Restore is fast because the saver reads one checkpoint row per thread plus its
writes; no full database scan.

## Startup

| Milestone | Time |
| --- | --- |
| DOM interactive | 13 ms |
| DOMContentLoaded | 95 ms |
| Load event | 95 ms |
| First paint | 40 ms |
| First contentful paint | 112 ms |

Localhost numbers; a cold network adds transfer time. The initial app transfer is
the gzip total above plus HTML and icons.

## Memory

29.75 MB JS heap after 30 tasks and 10 latency repeats, with a 2 GB heap limit in
this headless profile. The trace list is bounded at 400 events; messages grow with
the conversation, which is expected.

## Method

- `scripts/benchmark-browser.mjs` builds nothing itself; it serves `dist/`, starts
  the deterministic provider, drives the real UI with Playwright, and reads the
  runtime metrics the app records (`ttft`, `latency`, `iterations`, `tokens`,
  checkpoint values).
- 30 dataset tasks across 8 categories; each in a fresh session so the mock's
  plan index starts at zero.
- 10 repeats of a single-tool task for TTFT/total P50/P95.
- Full page reload for restore wall time; `restoreMs` is the runtime's own
  measurement around `getState()`.

## Caveats

1. Localhost and a local mock remove network and model variance; treat these as
   pipeline numbers.
2. Headless Chromium timings differ from a user's device, especially low-end
   mobile.
3. The fixture model emits small responses; token counts (241 per run) are fixed
   by the mock.
4. Memory is `performance.memory`, Chromium-only and approximate.
5. The real-model durations include anonymous queueing and are not comparative
   latency evidence.
