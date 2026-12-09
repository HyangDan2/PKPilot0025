# Developer manual

## Environment

Node 22, npm 10, Chromium for Playwright. The QA container requires
`NODE_OPTIONS=--require ./scripts/dns-shim.cjs` for Vitest (no `/etc/hosts`); the
npm script sets it.

```bash
npm ci
npm run dev
npm run typecheck
npm test
npm run test:e2e
```

## Configuration

- `vite.config.ts` — six published inputs plus `charts/`, `base:
  '/PKPilot0025/'`, manual chunks for React, LangGraph and Markdown.
- `vitest.config.ts` — jsdom, fake-indexeddb setup, JSON report to
  `docs/qa/vitest-results.json`.
- `playwright.config.ts` — Chromium/Firefox/WebKit projects, web servers for
  `dist` and the mock provider, JSON + HTML reporters.
- `eslint.config.js` — typescript-eslint recommended, `no-eval`, `no-new-func`.

## Conventions

- TypeScript strict; no `any` in public contracts (tool definitions use `any`
  only for variance).
- No hard-coded colours, spacing or font sizes in components; use tokens.
- UI strings live in `src/i18n/{en,ko,ja}.json`; user/model content is never
  translated.
- Agent code never imports React; UI never calls the provider directly.
- Tool code never imports UI.
- Errors carry an `ErrorKind`; messages are user-facing and redacted.
- No `eval`, `new Function`, dynamic script injection or remote code.

## Adding a page

1. Create `page/index.html` with `<div id="root">`.
2. Add a `src/main-page.tsx` entry.
3. Register it in `vite.config.ts` inputs.
4. Add the route to the header navigation and the smoke script.
5. If it must be public, add it to `SHELL` in `public/sw.js`.

## Adding a locale

1. Copy `src/i18n/en.json` and translate every value (keys must match).
2. Add the code to `LOCALES` and the `Locale` type.
3. Add the language option in Settings.
4. `tests/unit/i18n.test.ts` checks key parity and non-empty strings.
5. Add a visual baseline row for the locale.

## Working with the graph

- Keep tool choice in the model.
- New state channels go in `state.ts` with an explicit reducer.
- New nodes must be added to the graph and to the inspector's node list.
- If you insert a node after `approval`, update `interruptAfter`.
- Any side effect must be safe to replay from a checkpoint or guarded by a
  pending write.

## Working with the checkpointer

- Use `this.serde` for values.
- Never mutate a checkpoint after `put`.
- `putWrites` idempotence is per `(taskId, idx)`; do not change the key format
  without a migration.
- Corrupt data must throw `checkpoint_corrupt`.

## Testing advice

- Prefer the deterministic mock provider for E2E; assert user-visible outcomes,
  not internal state.
- A real-provider test is opt-in (`REAL_LLM=1`) and writes separate evidence.
- Do not update visual baselines to make a failing test pass; inspect the diff.
- Treat a BLOCKED result as blocked in any report.

## Debugging

- Browser console and `docs/qa/playwright-results.json`.
- `browser/` contains screenshots and attempt logs.
- A run's trace: Inspector → Checkpoint → Export trace (redacted).
- IndexedDB: DevTools → Application → IndexedDB → `runa`.
- Service worker: DevTools → Application → Service Workers → Unregister while
  developing.

## Build output

```
dist/
  index.html · app/ · docs/ · report/ · qa/ · benchmark/ · charts/
  assets/*.js|css
  brand/ · icons/ · diagrams/ · charts/ · screenshots/
  manifest.webmanifest · sw.js · 404.html
```

## Release checklist

- [ ] `npm run qa:static`
- [ ] `npm test`
- [ ] `npm run test:e2e`
- [ ] `REAL_LLM=1` real provider (optional, when a credential/endpoint is allowed)
- [ ] `node scripts/build-data.mjs`
- [ ] `node scripts/render-diagrams.mjs`
- [ ] `node scripts/render-charts.mjs`
- [ ] `npm run build`
- [ ] `node scripts/build-release.mjs`
- [ ] commit on `beta`, tag `v0.1.0`
- [ ] deploy + deployed smoke test
