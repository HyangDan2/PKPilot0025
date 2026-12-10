# Known limitations

Each item states the behaviour, its impact and the mitigation. Nothing here is
counted as a PASS in the QA report.

## Environment blocks

### 1. GitHub Pages deployment — BLOCKED by a GitHub App permission boundary
The repository exists (public, empty) and the release is committed locally on
`beta`, but GitHub rejects the first push:

```
! [remote rejected] beta -> beta (refusing to allow a GitHub App to create or
update workflow `.github/workflows/pages.yml` without `workflows` permission)
```

The app installation has `contents:write` and `actions:write` but no
`workflows:write` or `pages:write`. Because the repository is empty, the baseline
commit that adds `.github/workflows/pages.yml` is part of the first push; rewriting
history to drop it would remove the recorded baseline and CI, so it was not done.

**Unblock:** grant *Workflows: read and write* and *Pages: read and write* to the
app installation (https://github.com/settings/installations/179718766), then push
`beta`, merge to `main`, enable Pages (GitHub Actions), run
`scripts/smoke-deployed.mjs` against the live URL and push the `v0.2.0` tag.
Evidence: `docs/qa/live-smoke.json` (status BLOCKED, exact error).

### 2. Firefox E2E — BLOCKED
The QA container has no GTK libraries. Firefox exits with
`XPCOMGlueLoad error … libmozgtk.so`.

**Unblock:** run on a host with GTK 3, or use the Playwright Docker image.

### 3. WebKit E2E — BLOCKED
Playwright 1.56 expects a WebKit build that is not present; `newPage` closes
immediately.

**Unblock:** install the matching Playwright WebKit build on a host with its
native dependencies.

## Mock Mode limitations

### M1. Simulated model
Mock Mode generates answers from `MOCK_SCENARIO_LIBRARY.json` and quotes the real
tool output. It does not measure or claim model intelligence, and token counts are
labelled `SIMULATED`. TTFT and total latency include an intentional streaming
delay; the inspector and benchmark separate it from real runtime time.

### M2. Unsupported prompts are not answered
A prompt outside M01–M12 returns the scenario list instead of a normal answer.
This is deliberate: the demo must not fabricate a result.

### M3. Session-cumulative tool trace
The inspector's Tools tab shows the checkpointed `toolTrace` for the whole demo
session, so earlier runs of that session are included. Reset the demo workspace
for a clean trace. (AUD-020)

### M4. Toast stacking
Repeated actions such as Reset can leave several toasts visible for longer than
the 4 s timeout because the timer effect restarts on every new toast. Cosmetic.
(AUD-019)

### M5. CI does not run E2E
The Pages workflow runs typecheck, unit/integration tests and the build, but not
Playwright (the runner has no browsers installed). Mock Mode E2E evidence is
produced locally and attached under `docs/qa/`. (AUD-026)

## Product limitations

### 4. API key disappears on reload
The key is memory-only by design. After a reload or tab-close the user must
re-enter it, including before resuming an interrupted run.

**Mitigation:** one-field entry in Settings; the provider profile is remembered.
No change is planned without an explicit request, because persisting the key
would weaken the promise the product makes.

### 5. IndexedDB can be evicted
Browsers may delete origin data under storage pressure or when the user clears
site data. Workspace files, sessions and checkpoints can be lost.

**Mitigation:** storage usage is shown, the privacy panel explains it, and ZIP
export/import provides a durable copy. `navigator.storage.persist()` is not
requested automatically.

### 6. No encryption at rest
Workspace data is stored unencrypted in IndexedDB. A key stored beside it in the
same origin would not add meaningful protection against script access.

**Mitigation:** keep sensitive material out of the workspace; export and store
elsewhere; use a dedicated browser profile.

### 7. Approval uses a compile-time breakpoint
LangGraph's dynamic `interrupt()` requires `AsyncLocalStorage`, unavailable in
browsers. Rúna pauses after the `approval` node and resumes through
`graph.updateState`. Behaviour is single-use and verified, but the pause point is
fixed at compile time.

**Impact:** a future node inserted after `approval` would also be included in the
breakpoint; change `interruptAfter` if the graph changes.

### 8. Provider CORS and mixed content
The browser enforces the provider's CORS policy and blocks HTTP endpoints from
HTTPS pages. A local LLM server must send CORS headers and, from GitHub Pages,
must be reachable over HTTPS.

**Mitigation:** specific error classes and messages; allowlist for HTTP tool
hosts does not bypass the browser's provider rules.

### 9. Tool-calling quality depends on the model
Rúna sends valid tool schemas, but a model that does not support function calling
or ignores them will answer poorly. The capability probe reports *unknown* when
no tool call comes back.

**Mitigation:** choose a model with tool support; the probe result is visible in
Settings.

### 10. HTTP tool is not a general browser
The HTTP tool blocks private/loopback hosts, URL credentials and redirects, caps
the response size, and requires approval except for allowlisted GETs. It is not a
web scraper and does not render JavaScript pages.

### 11. Workspace scale
Optimised for personal use: 5 MB per upload, 50 MB / 500 files per ZIP. The file
list is loaded per workspace, not virtualised for tens of thousands of files.

### 12. No server-side scheduling or background runs
Closing the tab stops the agent. A checkpoint makes resume possible, but there is
no worker that continues a run while the browser is closed. That is the price of
"no agent server".

### 13. Real-model benchmark is small and noisy
Three real tasks on a free anonymous endpoint, with queueing. It proves tool
calling end to end; it does not establish model quality or production latency.

**Mitigation:** the 30-task fixture benchmark measures the pipeline separately;
labels are explicit in the dashboards.

### 14. AGCore is not compared
AGCore is named as a future comparison candidate. No AGPilot/HDAI repository was
modified and no AGCore numbers are claimed.

### 15. Firefox/WebKit visual baselines absent
The 38 visual baselines are Chromium-only because those engines cannot launch
here. The CSS avoids Chromium-only features, but this is unverified until the
suites run on those engines.

### 16. Dev-only dependency advisories
The full audit reports advisories in Vitest's UI server / `@vitest/mocker` /
tinypool. They are development tools; CI runs the static build and tests, never
the Vitest UI server. Runtime audit (`--omit=dev`) is clean. Recorded as INFO in
`docs/qa/static-analysis.json` rather than suppressed.
