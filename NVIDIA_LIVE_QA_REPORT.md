# NVIDIA Live LLM QA — Rúna (PKPilot0025)

**Work order:** `PKPilot0025-WO-LIVE-01` · QA Engineering only · one-shot
**Status:** **BLOCKED — waiting for a human officer to register the workflow**
**Repository:** HyangDan2/PKPilot0025 · **branch:** `beta` · **harness commit:** `56609b7`
**Workflow run:** not started (no run exists yet)
**Model under test:** not selected (Gate A selects it from a live tool-calling probe)

---

## 1. Verdict summary (work order §8 fields)

| Field | Result |
|---|---|
| NVIDIA Authentication | **NOT RUN** — the credential is only reachable from GitHub Actions; the workflow that injects it cannot be registered by this agent (see §2) |
| Browser Direct Connection | **BLOCKED** — measured: `integrate.api.nvidia.com` returns no `Access-Control-Allow-Origin` on the preflight or on the simple response, so a browser page cannot read a cross-origin response (evidence: `docs/qa/nvidia-live/cors-preflight.txt`) |
| Proxy-assisted Connection | **NOT RUN** — harness implemented and rehearsed locally, real-provider execution pending |
| Real Agent E2E | **NOT RUN 0/12** — 12-case suite implemented; locally rehearsed 11/12 passing against a stand-in endpoint (not a product result, see §5) |
| Intelligence Benchmark | **NOT RUN 0/30** — 30-task runner implemented; locally rehearsed on 8 tasks against a stand-in endpoint (not a product result) |
| Actual Model | not selected — Gate A probes `nvidia/nemotron-3.5-lightning-30b-a3b`, `moonshotai/kimi-k3.1-pro`, `qwen/qwen4-35b-a3b`, `meta/llama-3.3-70b-instruct`, `nvidia/llama-3.3-nemotron-super-49b-v1.5`, `mistralai/mistral-large-4-1t-a52b` in that order and keeps the first that returns a valid `calculator` tool call |
| Token Consumption | N/A (no provider call yet) |
| P50 / P95 Latency | N/A (no provider call yet) |
| Product Defects | none verified — nothing was run against the live provider |
| External API Limitations | no CORS header (see above); tool support is per model, not per endpoint, so the model must be proven by probe |
| Workflow Run URL | none |
| Commit SHA | `56609b7` (QA harness on `beta`) |
| **Final Verdict** | **BLOCKED — Awaiting Human Officer action to register `.github/workflows/live-llm-qa.yml` on `beta` and `main` (`[skip ci]`)** |

---

## 2. Why it is blocked

Registering the workflow is the only step that cannot be done through this
agent's GitHub connection:

```
$ git push origin beta
! [remote rejected] beta -> beta (refusing to allow a GitHub App to create or
  update workflow `.github/workflows/live-llm-qa.yml` without `workflows` permission)
```

The same operation through the REST contents API returns `403 Resource not
accessible by integration`. The App used for this repository's commits does not
hold the `workflows` permission, so **no** file can be created or changed under
`.github/workflows/` — by design of the installation, not by a transient error.

`workflow_dispatch` also requires the workflow file to exist on the default
branch, so both `beta` and `main` need the file before the QA run can be
dispatched with `--ref beta`.

The repository already handled this exact constraint once: `docs/ci/pages.yml.example`
is an archived copy of a workflow, added back through the web UI. The live QA
workflow follows the same pattern as `docs/ci/live-llm-qa.yml.example`.

---

## 3. Human Officer runbook (one-time, ~2 minutes)

Do these three steps once; the QA run itself is then executed by the agent with
one command.

**Step 1 — add the workflow on `beta`**

1. Open https://github.com/HyangDan2/PKPilot0025/new/beta?filename=.github/workflows/live-llm-qa.yml
2. Paste the whole body of `docs/ci/live-llm-qa.yml.example`, **without** its
   14-line header (the part that starts with `# Archived copy` up to and
   including the blank line before `name: Live LLM QA (NVIDIA)`). The clean copy
   is also attached as `downloads/live-llm-qa.yml` (sha256 `7cfc778f…`).
3. Commit. Any message is fine; adding `[skip ci]` is harmless.

**Step 2 — add the same file on `main`**

1. Open https://github.com/HyangDan2/PKPilot0025/new/main?filename=.github/workflows/live-llm-qa.yml
2. Same content.
3. Commit with **`[skip ci]` in the message**, e.g.
   `ci(qa): add live-llm-qa workflow [skip ci]`.
   Without it, this push also fires `.github/workflows/pages.yml` on `main`
   and redeploys the production GitHub Pages site — a production redeploy this
   work order does **not** authorise.

**Step 3 — hand back**

Reply that the file is on both branches. The agent then runs:

```
gh workflow run live-llm-qa.yml --ref beta
```

and follows the run (`gh run watch`), downloads the `nvidia-live-qa-evidence`
artefact, commits the evidence (report, results JSON, benchmark CSV, screenshots,
charts, traces, leak-scan) to `beta`, and reports the §8 fields with real numbers.

Alternative (one-time, instead of steps 1–2): grant the Pickle GitHub App the
**Workflows: Read and write** permission at
https://github.com/settings/installations → Pickle → Configure → Permissions.
The agent can then push the workflow to both branches itself with `[skip ci]`
commits and dispatch the run.

---

## 4. What is already built and verified (QA harness, `beta @ 56609b7`)

No product code, product UI or Pages workflow is modified. Everything lives in
QA-only paths.

| Path | Purpose |
|---|---|
| `.github/workflows/live-llm-qa.yml` (source: `docs/ci/live-llm-qa.yml.example`) | `workflow_dispatch` only, `ubuntu-latest`, `timeout-minutes: 60`, `concurrency` (cancel in progress), `permissions: contents: read`, secret masked with `::add-mask::` and only checked for presence |
| `scripts/live-qa/proxy.mjs` | QA-only loopback proxy (`127.0.0.1`) that injects `Authorization` upstream. The browser only ever holds the placeholder `qa-loopback-proxy`, so the key cannot reach the DOM, a screenshot, a Playwright trace or the bundle. Logs method/path/model/status/timing/token totals only, with call and wall-clock caps |
| `scripts/live-qa/gate-a.mjs` | Authentication, model availability, chat completion, streaming, tool calling, model selection by live probe, and browser CORS measurement with a placeholder credential |
| `tests/e2e/live-nvidia.spec.ts` | Gate B — 12 cases on the production build: LIVE-01 conversation, 02 streaming, 03 calculator, 04 multi-step, 05 CSV, 06 chart, 07 workspace create/read, 08 human approval, 09 consecutive turns, 10 checkpoint restore, 11 cancel + follow-up, 12 inspector consistency. Each case records the tool names, tool results, checkpoint id, provider-reported tokens and its own exported runtime trace |
| `scripts/live-qa/benchmark.mjs` | Gate C — the repository's existing 30-task dataset, unchanged, on the live model; per-task tokens and LLM calls come from the provider's `usage` field via the proxy; stops on quota/rate limit and keeps partial results |
| `scripts/live-qa/{run,report,charts,secret-scan}.mjs` | Orchestrator, §8 report writer, two charts (task success rate, latency distribution), and a credential-leak scan over every artefact **and** every Playwright trace archive (recorded network payloads included) |
| `scripts/live-qa/assert-no-credential-in-dist.mjs` | Fails the workflow if `dist/` contains the secret, an `nvapi-` shaped key, or any reference to the QA proxy |

---

## 5. Local rehearsal (mechanics only — **not product results**)

To make sure the harness itself is sound before spending provider quota, the
suites were rehearsed on this machine against a throwaway stand-in endpoint
(`503`-style local fixture that replays the dataset plans). It is not committed,
never runs in CI, and its numbers must not be read as Rúna results.

- Gate A: authentication, chat, streaming (SSE chunks, TTFT) and tool-calling
  probe paths all exercised; model selection logic exercised.
- Gate B: 11 of 12 cases passed; LIVE-11 (cancel) was verified separately with a
  direct probe — pressing Stop 900 ms into a run produced `status: cancelled` and
  the follow-up turn completed. In the suite run the stand-in answered faster
  than the Stop button could be pressed, which is a fixture-speed artefact.
- Gate C: 8 tasks ran end-to-end, the CSV/JSON artefacts and the report rendered.
- Charts and report generated; credential-leak scan passed over 118 files and 2
  trace archives.

Defects found in the harness during rehearsal were fixed (retrying expectations
for the file viewer, cumulative case persistence across Playwright worker
restarts, streaming growth sampling from inside the page, approval handling, and
a 20 s per-task wait that had inflated the benchmark).

**One product observation** (to be confirmed on the real run): after an approved
tool call, the successful `toolTrace` entry does not carry the approval reason —
only denied calls do. The runtime event log does record
`approval_requested`/`approval_decided`, so the approval is evidenced, but the
trace row itself has no audit field. Recorded as a hardening suggestion, not a
runtime defect.

---

## 6. What remains unverified (must not be claimed)

- Whether the NVIDIA account behind the Actions secret authenticates at all, and
  which models that account can reach.
- Which model actually supports tool calling in this deployment, and its end-to-end
  behaviour inside Rúna.
- Real E2E results (0/12 so far), real benchmark results (0/30), real token
  consumption, real TTFT/end-to-end latency, real P50/P95.
- Whether the product defect list for Rúna is empty, and whether the proxy path
  changes any behaviour versus a hypothetical direct path (it should not: the
  proxy forwards the OpenAI-compatible payload unmodified).

---

## 7. Evidence index

| Artefact | Path |
|---|---|
| This report | `NVIDIA_LIVE_QA_REPORT.md` |
| Machine-readable status | `NVIDIA_LIVE_QA_RESULTS.json` |
| CORS measurement (raw headers) | `docs/qa/nvidia-live/cors-preflight.txt` |
| Workflow source for the human officer | `docs/ci/live-llm-qa.yml.example` (clean copy: `downloads/live-llm-qa.yml` in the workspace) |
| Human officer runbook (Korean) | `docs/qa/nvidia-live/HUMAN_OFFICER_RUNBOOK.md` |
| Gate A / B / C raw outputs | written by the run into `docs/qa/nvidia-live/{gate-a,gate-b,gate-c}.json`, `benchmark-raw-results.csv`, `screenshots/`, `traces/`, `charts/` |

---

## 8. How the blocked state resolves

1. Human officer adds `.github/workflows/live-llm-qa.yml` to `beta` and `main`
   (or grants the App the `workflows` permission).
2. Agent runs `gh workflow run live-llm-qa.yml --ref beta`.
3. The workflow builds the production bundle, installs Chromium, starts the
   loopback proxy, runs Gate A → Gate B → Gate C, renders the charts, writes the
   §8 report from measured numbers, scans every artefact for the credential and
   uploads `nvidia-live-qa-evidence`.
4. Agent downloads the artefact, commits the evidence to `beta`, and replaces
   this status report with the measured report.
