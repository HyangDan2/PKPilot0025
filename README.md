# Rúna

**Browser-Native AI Agent · Official LangGraph.js · No agent server**

[![release](https://img.shields.io/badge/release-v0.1.0-8B6CE8)](CHANGELOG.md)
[![runtime](https://img.shields.io/badge/runtime-LangGraph.js%201.7.7-A78BFA)](docs/04-agent-runtime.md)
[![license](https://img.shields.io/badge/license-MIT-1D192B)](LICENSE)

![Rúna banner](public/brand/readme-banner.png)

Rúna (`PKPilot0025`) is a complete AI agent that runs in a browser tab. The graph,
tools, workspace, checkpoints and execution trace all live in the page; the only
network call is to the OpenAI-compatible provider the user configures. There is
no agent server, no account and no telemetry.

- **No API key?** Press **Try Demo — No API Key Required** (`app/?mode=mock`):
  twelve scenarios (M01–M12) run on the same graph, tools, workspace and
  checkpointer with a simulated model, an isolated demo workspace, zero network
  calls and clearly labelled `SIMULATED` tokens. See `MOCK_MODE_SPEC.md`.
- **Runtime**: official `@langchain/langgraph` 1.7.7 — one `StateGraph`, a
  conditional edge, an iterative tool loop, `streamEvents` token streaming,
  iteration cap, cancellation, tool-failure recovery, execution trace and human
  approval for sensitive actions.
- **Provider**: any OpenAI-compatible endpoint (OpenAI, Azure-style gateways,
  local LLM servers with CORS, Pollinations). API key is held in a module-level
  map, never in localStorage or IndexedDB.
- **Tools**: 11 built-in tools with Zod input/output schemas and an explicit
  permission policy. No `eval`, no `new Function`.
- **Persistence**: IndexedDB workspace, sessions and a contract-compliant
  `BaseCheckpointSaver`. Reload restores the conversation; a reload mid-run
  resumes without repeating completed tool calls.
- **UI**: HD2Lab design system (navy & lavender), three resizable panels,
  live graph / timeline / tool trace / state / checkpoint inspector, mobile
  drawers, dark/light/system themes, EN · KO · JA, onboarding, tutorial and
  eight sample workspaces.

## Quick start

```bash
npm ci
npm run dev          # http://localhost:5173/PKPilot0025/
npm run build        # static site in dist/
npm test             # unit + integration
npm run test:e2e     # Chromium E2E on the production build
```

Then open the app, choose **AI Provider settings**, enter a Base URL
(`https://api.openai.com/v1`), a model id and your key. The key is not saved;
re-enter it after a reload.

## Published routes

| Route | Content |
| --- | --- |
| `/PKPilot0025/` | Product landing |
| `/PKPilot0025/app/` | Application |
| `/PKPilot0025/docs/` | Documentation (15 documents) |
| `/PKPilot0025/report/` | Engineering dashboard (12 tabs) |
| `/PKPilot0025/qa/` | QA dashboard (scorecard, scenarios, browsers, visual, security) |
| `/PKPilot0025/benchmark/` | Benchmark dashboard |

The GitHub Pages URL is `https://hyangdan2.github.io/PKPilot0025/`. Deployment is
pending creation of `HyangDan2/PKPilot0025`; everything else was built and tested
locally as a production bundle served under the same sub-path.

## Verification at a glance

| Gate | Result |
| --- | --- |
| TypeScript / ESLint / production build | PASS (0 errors) |
| Unit + integration | 76 / 76 PASS |
| Playwright E2E (Chromium) | 37 PASS, 2 real-provider specs skipped by default |
| Visual regression | 38 baselines (6 viewports × 2 themes × 3 locales + landing) |
| Accessibility (axe, WCAG 2.1 AA) | 6 / 6 pages PASS |
| Real LLM tool calling | 3 / 3 tasks PASS (live anonymous endpoint) |
| Fixture benchmark | 30 / 30 tasks, P50 158 ms |
| Firefox / WebKit E2E | BLOCKED by host libraries (not counted as PASS) |
| GitHub Pages deployment | PENDING (repository not created yet) |

See [QA_REPORT.md](QA_REPORT.md), [ENGINEERING_REPORT.md](ENGINEERING_REPORT.md)
and [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Repository layout

```
src/agent/      LangGraph graph, OpenAI-compatible model, errors, prompt, state
src/tools/      11 tools, schemas, path/HTTP policy
src/storage/    IndexedDB schema, workspace, checkpointer
src/runtime/    run controller (events, metrics, trace, checkpoint)
src/app/        shell, chat, workspace explorer, inspector, settings, samples
src/dashboard/  engineering / QA / benchmark dashboards
src/docs/       documentation renderer
src/i18n/       en, ko, ja
src/styles/     HD2Lab tokens and layout
tests/          unit, integration, Playwright E2E and visual baselines
scripts/        QA, benchmark, diagram/chart and release tooling
docs/           specifications, evidence, diagrams, screenshots, charts
```

## Brand

The HD2Lab mark and wordmark are used unmodified from
`HyangDan2/HyangDan2.github.io` (`assets/favicon.svg`, `assets/LOGO.png`, commit
`9ae4fd94`). Design tokens come from `HyangDan2/ApplicationHub`
(`css/style.css`, commit `e19d0a2a`). Rúna's own mark (hexagon + Raidō rune) is
new vector work in this repository. Contact: hyperdimensionaldesignlab@gmail.com.

## License

MIT — see [LICENSE](LICENSE). Rúna is an independent HD2Lab product; it is not
affiliated with LangChain or any model provider.
