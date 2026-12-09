# Developer guide

## Requirements

- Node 22 (the QA container uses `v22.14.0`)
- npm 10
- Chromium for Playwright (`npx playwright install chromium`)

```bash
npm ci
npm run dev
```

Vite serves `/PKPilot0025/` on port 5173. The app, docs, report, qa and benchmark
pages are separate HTML entries; `/charts/` is an unlinked page used by the chart
extraction script.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server |
| `npm run build` | Typecheck (`tsc -b`) + production build to `dist/` |
| `npm run preview` | Preview the build |
| `npm test` | Vitest unit + integration (jsdom, fake-indexeddb) |
| `npm run test:unit` / `test:integration` | Subsets |
| `npm run test:e2e` | Build + Playwright Chromium E2E |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint flat config |
| `npm run qa:static` | Typecheck, lint, audits, build, secret scan → `docs/qa/static-analysis.json` |
| `npm run qa:browsers` | Firefox/WebKit launch attempts (host-dependent) |
| `npm run bench` | 30-task browser benchmark → `docs/benchmarks/benchmark_browser.json` |
| `npm run diagrams` | Render Mermaid sources to SVG |
| `npm run charts` | Extract chart SVGs from the build |
| `npm run data` | Rebuild `src/data/*.json` from evidence |
| `npm run release` | Build, hash artifacts and write `RELEASE_MANIFEST.json` |

`npm test` sets `NODE_OPTIONS=--require ./scripts/dns-shim.cjs` because this QA
container has no `/etc/hosts`; Vitest resolves `localhost` at startup. The shim
answers only that name and touches nothing else.

## Source map

```
src/
  agent/
    graph.ts        buildAgentGraph({ model, toolContext, options, checkpointer })
    state.ts        Annotation channels + reducers
    prompt.ts       system prompt (locale-aware, approval rules)
    chatModel.ts    OpenAICompatibleChatModel + SSEDecoder + toOpenAIMessages
    provider.ts     listModels(), probeCapabilities()
    errors.ts       ErrorKind, AgentError, classifyHttpError(), classifyFetchFailure()
    redact.ts       registerSecret(), redact(), redactValue()
  runtime/
    controller.ts   AgentRuntime: send, stop, loadState, resumeInterrupted,
                    buildTraceExport, getGraphStructure
  tools/
    types.ts        ToolDefinition, ToolContext, normalizePath, fail()
    jsonSchema.ts   zodToJsonSchema (Zod 4 native, draft-7)
    index.ts        ALL_TOOLS, TOOL_NAMES, openAIToolSchemas()
  storage/
    idb.ts          openDatabase(), idbGet/Put/Delete, estimateStorage
    workspaceStore.ts
    checkpointSaver.ts
  app/              React shell (see ARCHITECTURE.md)
  dashboard/        Charts.tsx + Dashboard.tsx (engineering/QA/benchmark)
  docs/             Docs.tsx renders docs/*.md with marked + DOMPurify
  i18n/             en.json, ko.json, ja.json, provider + translate()
```

## Adding a tool

1. Create `src/tools/myTool.ts`:

```ts
import { z } from 'zod';
import type { ToolDefinition } from './types';

const inputSchema = z.object({ path: z.string().describe('Workspace path') });
const outputSchema = z.object({ bytes: z.number() });

export const myTool: ToolDefinition<z.infer<typeof inputSchema>, z.infer<typeof outputSchema>> = {
  name: 'my_tool',
  title: 'My tool',
  description: 'One sentence the model reads.',
  permission: 'read',                 // read | write | external
  inputSchema,
  outputSchema,
  approvalReason: (args, ctx) => null, // return a string to require approval
  async execute(args, ctx) {
    const path = // ... validate with normalizePath if it is a path
    return { data: { bytes: 0 }, content: 'human/model readable summary' };
  },
};
```

2. Register it in `src/tools/index.ts` (`ALL_TOOLS`). The OpenAI schemas and the
   QA count follow automatically.
3. Add a unit test in `tests/unit/tools.test.ts` (valid, invalid, permission).
4. If it can write or reach the network, add an approval test and update
   `docs/05-tool-guide.md`.

Rules: no `eval`/`new Function`; validate input with Zod; return a short
`content` string (the model sees it) and structured `data`; never log secrets;
respect `ctx.maxReadBytes` / `maxHttpBytes`.

## Adding a provider quirk

`OpenAICompatibleChatModel` is a `BaseChatModel` with a deliberately small
surface: `_generate` (non-stream) and `_streamResponseChunks` (stream). It parses
SSE with `SSEDecoder`, buffers tool-call deltas by index, emits a final
`AIMessageChunk` with complete `tool_calls`, and maps errors through
`classifyHttpError`. Keep provider-specific behaviour out of the graph.

## Tests

- **Unit** — pure logic: parser, schemas, paths, redaction, SSE, errors,
  i18n keys, Markdown sanitization.
- **Integration** — fake IndexedDB: workspace CRUD, ZIP, checkpointer contract,
  graph routing/approval/limit/loop, credential persistence.
- **E2E** — Playwright against `dist/` under `/PKPilot0025/`, with
  `scripts/mock-provider.mjs` (deterministic OpenAI-compatible server) and
  `scripts/serve.mjs`. Scenarios are selected with a `[[Sxx]]` marker.
- **Real provider** — `REAL_LLM=1 npx playwright test tests/e2e/real-llm*.spec.ts`
  calls the public Pollinations endpoint. Never merge fixture and real results.

Visual baselines live in `tests/e2e/visual.spec.ts-snapshots/`. Update them with
`--update-snapshots` only after an intentional UI change and review the diff.

## Checkpointer notes

- Extend `BaseCheckpointSaver`; use `this.serde`, not `JSON.stringify` directly.
- Store the serialized checkpoint and metadata with a `type` column.
- `getTuple` with no `checkpoint_id` returns the newest by `checkpointId` and sets
  `parentConfig` from `parentId`.
- `putWrites` is idempotent per `(taskId, idx)`; sort pending writes by
  `(taskPath, taskId, idx)`.
- `list` iterates newest first and honours `limit`, `before` and `filter`.
- JSON-serializable checks are not enough: checkpoint values contain
  `BaseMessage` instances. The integration test asserts `instanceof`.

## Release

```bash
npm run qa:static
npm test
npm run test:e2e
node scripts/build-data.mjs
npm run diagrams
npm run charts
npm run build
node scripts/build-release.mjs
```

Then commit on `beta`, tag `v0.1.0` and let Pages deploy. The current repository
has no remote; see `KNOWN_LIMITATIONS.md`.
