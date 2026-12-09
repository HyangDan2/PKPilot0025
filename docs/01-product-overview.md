# Product overview

## What Rúna is

Rúna is a personal AI agent that runs entirely in a browser tab. It can read and
write a private workspace, calculate, inspect data, call approved HTTP endpoints,
draw charts and keep a checkpointed conversation — without an account, an agent
server or a database the user does not control.

The product name is Rúna (PKPilot0025). Rúna is the agent persona; PKPilot0025 is
the repository and release code.

## Who it is for

- **Developers and analysts** who want an agent over local files without sending
  the files to a backend.
- **People with their own model access** — OpenAI, a company gateway, a local LLM
  server, or an anonymous OpenAI-compatible endpoint.
- **Reviewers** who need to see *how* an answer was produced: graph, tools,
  arguments, durations, tokens, checkpoints.

It is not a multi-user workspace, a hosted SaaS, a coding agent with shell access,
or a replacement for a server-side workflow engine.

## Principles

1. **The browser is the runtime.** The graph, tools, files and checkpoints live in
   the page. The only network call is to the provider the user configured.
2. **The model decides.** There is no keyword router or regex intent forcing. If
   the model does not call a tool, none runs.
3. **The user owns the irreversible.** Overwrites, external requests and sensitive
   data require an explicit approval. Model text cannot approve.
4. **Show the work.** Every run exposes its graph, timeline, tool calls and
   checkpoint; evidence is a first-class product surface.
5. **Never fake a result.** A blocked test is reported blocked. Fixture and real
   model results are separate artifacts.

## Capabilities

| Capability | Detail |
| --- | --- |
| Conversation | Multi-turn, streaming, Markdown, code highlighting, stop, regenerate |
| Tools | 11 built-in tools: calculator, datetime, text, JSON, CSV, workspace list/read/write/search, HTTP, chart |
| Workspace | Folders, upload/download, drag & drop, rename, delete, search, ZIP export/import |
| Persistence | IndexedDB sessions and checkpoints; reload restore; mid-run resume without duplicate tools |
| Runtime inspector | Live graph, event timeline, tool trace, state, checkpoint, trace export |
| Providers | Any OpenAI-compatible base URL; model listing; streaming/tool capability probe; 8+ error classes |
| UI | HD2Lab theme, dark/light/system, resizable three panels, mobile drawers |
| Languages | English, Korean, Japanese |
| Onboarding | Six-step first-run flow, interactive tutorial, eight sample workspaces |
| Product pages | Landing, app, documentation, engineering/QA/benchmark dashboards |
| PWA | Installable shell, offline start, no provider caching |

## Routes

| Route | Purpose |
| --- | --- |
| `/PKPilot0025/` | Landing: what it is, how it works, launch |
| `/PKPilot0025/app/` | The agent |
| `/PKPilot0025/docs/` | 15 specifications and manuals |
| `/PKPilot0025/report/` | Engineering dashboard, 12 tabs |
| `/PKPilot0025/qa/` | QA scorecard and evidence |
| `/PKPilot0025/benchmark/` | Fixture and real-model results |

## Status

v0.1.0 is a **local release candidate**. The production bundle builds and passes
its Chromium QA; remote publication is pending repository creation. See
`KNOWN_LIMITATIONS.md`.

## Ownership

HD2Lab · hyperdimensionaldesignlab@gmail.com · MIT. The HD2Lab marks are used
unmodified; Rúna's mark is original vector work. Rúna is not affiliated with
LangChain or any model provider.
