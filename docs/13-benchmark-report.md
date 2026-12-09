# Intelligence and pipeline benchmark

Two separate measurements are reported and never averaged:

1. **Fixture pipeline** — 30 tasks through the real graph, tools, IndexedDB and
   UI with a deterministic OpenAI-compatible server. It measures the product, not
   a model.
2. **Real model** — 3 tasks on the public Pollinations endpoint, official
   LangGraph agent versus the same model with no tools.

## Dataset (30 tasks, 8 categories)

| Category | Tasks | Examples |
| --- | --- | --- |
| arithmetic | 5 | `(1280×1.15)`, `sqrt(144)+12`, `2^10`, `max·min`, `%` |
| datetime | 3 | +45 days, day difference, time-zone format |
| text | 5 | uppercase, character count, slugify, literal replace, word count |
| json | 3 | validate, dot-path get, merge |
| csv | 4 | describe, head, unique, group-by sum |
| workspace | 4 | write, read, list, search |
| chart | 2 | bar, pie |
| multi-tool | 4 | calculator+datetime, write+read, validate+uppercase, read+describe |

Every task has a plan (tool calls and arguments) and an expected answer token.
The fixture server follows the plan; the graph decides nothing here. The dataset
is public in `benchmark/dataset.json`.

## Fixture results

| Metric | Value |
| --- | --- |
| Success | **30 / 30 (100%)** |
| Task latency P50 / P95 | 158 ms / 200 ms |
| TTFT P50 / P95 | 31 ms / 36 ms |
| Tool execution P50 / P95 | 1 ms / 4 ms |
| Tool calls recorded | 36 |
| Tokens per run | 241 (fixed by fixture) |

By category (pass / tasks): arithmetic 5/5, datetime 3/3, text 5/5, json 3/3,
csv 4/4, workspace 4/4, chart 2/2, multi-tool 4/4.

What this establishes: every tool schema is callable, the graph loops correctly
for 2–3 calls, workspace state persists across tasks, charts are produced, and the
UI presents results. What it does **not** establish: model reasoning or tool
selection quality.

## Real model

Endpoint: `https://text.pollinations.ai/openai`; model `openai`; anonymous tier;
no credential. Chromium, production build.

| Task | Agent | Pure LLM |
| --- | --- | --- |
| Calculator `(1280×1.15)+sqrt(144)` | PASS — calculator tool, **1484**, 49 s | PASS — answered **1,484** in 4.8 s |
| +45 days from 2026-12-10 | PASS — datetime tool, **2027-01-24**, 90 s | PASS — **2027-01-24** in 45 s |
| Create + read `notes/real.txt` | PASS — write + read, content verified, 93 s | FAIL — "I can't access workspace tools", 0.5 s |

Totals: **agent 3/3**, **pure LLM 2/3**. The failing task requires a tool; the
pure model has none. That is a capability gap, not a reasoning failure.

The agent runs executed tools in the browser: the calculator returned 1484, the
datetime tool returned 2027-01-24, and the workspace task created and read back a
24-byte file. Evidence: `docs/qa/real-llm.json`,
`docs/qa/real-llm-workspace.json`, `docs/benchmarks/benchmark_real.json`.

### Latency caveat

The anonymous endpoint queues requests. The same model took 4.8 s for one pure
call and 49–93 s through the agent. Latency here is evidence that the path works,
not a performance comparison. A controlled comparison needs a paid endpoint with
fixed quotas.

## Pure-LLM vs agent design

- Both use the same provider and model.
- The pure prompt adds "You have no tools" and sends no `tools` array.
- The agent runs the full Rúna graph with the 11 tool schemas.
- Expected answers are compared after removing thousands separators (the pure
  model wrote `1,484`).

## AGCore

AGCore is named in the work order as a future comparison candidate. No AGPilot or
HDAI repository was modified, and no AGCore numbers are claimed. A future run
would use the same 30-task dataset and the same scoring, with its own runtime.

## Reproduce

```bash
npm run build
node scripts/benchmark-browser.mjs          # fixture, writes browser JSON
REAL_LLM=1 npx playwright test tests/e2e/real-llm.spec.ts
REAL_LLM=1 npx playwright test tests/e2e/real-llm-workspace.spec.ts
node scripts/benchmark-real.mjs             # pure calls + merge
```

## Limitations

1. Fixture success is plumbing, not intelligence.
2. Real coverage is 3 tasks; a broader benchmark needs a stable endpoint.
3. Latency is queue-dominated.
4. Some tasks can be solved without tools (arithmetic); only the workspace task
   is a true capability separator.
5. No statistical significance is claimed from 3 or 30 runs.
