# UAT Reproduction Report — WO-BNA-HF01

Product: **Rúna (PKPilot0025)** · Work order: **WO-BNA-HF01** (+ ADDENDUM **FIX-07**)
Baseline: `beta` fast-forwarded to `main` = **`cd7f941`** (main `cd7f941`, beta `b86d084`; `cd7f941` is a fast-forward descendant of beta)
Method: production build (`vite build`) served at `http://127.0.0.1:4173/PKPilot0025/`, driven in headless Chromium with one browser context, one workspace and one session kept open across every step — the same conditions a reviewer uses.
Raw captures: `docs/qa/hf01-before.json`, `docs/qa/hf01-after.json` · screenshots: `/workspace/downloads/pkpilot0025-hf01/before/` and `after/`.

Steps reproduced, in this order, without a reload and without Reset Demo:

1. Enter Mock Mode (`?mode=mock`)
2. M01 (conversation, 0 tools)
3. M02 (calculator, 1 tool)
4. M03 (CSV analysis, 3 tools)
5. M04 (chart from CSV, 3 tools + SVG artifact)
6. Click a workspace file name in the file tree
7. Re-run the same scenario (M02) in the same session — turn 2, then turn 3
8. Create a new session and run M02 again

For each step the harness recorded: runtime status, turn id, message count, checkpoint id, workspace lock (`navigator.locks.query()` + the app's lock state), composer/send enabled state, tool-trace entries and errors, and console/page errors.

## Before — reproduced defects

| Step | Runtime status | Turn | Tool result | Viewer | Notes |
| --- | --- | --- | --- | --- | --- |
| boot | — | — | — | — | lock `held`, no read-only badge |
| M01 | completed | — | 0 tools | — | ok |
| M02 | completed | — | `calculator` ok | — | ok |
| M03 | completed | — | 3 tools ok | — | ok |
| M04 | completed | — | 3 tools ok | — | ok |
| click `data/sales-demo.csv` | completed | — | — | **none** | the file name was not clickable; the centre area stayed on Chat (`hasViewer: false`) |
| M02 (turn 2) | completed | — | `calculator` ok | — | ok |
| **M02 (turn 3)** | **completed** | — | **`loop_abuse`** | — | tool trace: *“Identical tool call repeated too many times…”* — the call was **not executed**, yet the run still reported `completed` and the answer quoted a success-looking summary |
| new session | idle | — | — | — | ok |
| M02 (new session) | completed | — | `calculator` ok | — | ok (a new thread hides the defect — Fail-Closed violation: the only workaround was a new session or a reload) |

Additional before-measurements:

- **UAT-01 (layout)** — at a 932 px viewport the control bar wrapped to two rows (**77–83 px** tall vs 44 px after) and the scenario label and the Export/Reset buttons were cut off at the right edge; the bar had no container-relative layout at all (`before/60-responsive-*.png`).
- **UAT-02 (lifecycle)** — the duplicate-call guard counted the **whole session**: a correctly executed call in an earlier turn stopped an identical call in the current turn. Status still reported `completed`, and no UI signal explained the skipped tool.
- **UAT-03 (viewer)** — clicking a file name produced nothing: `hasViewer: false`. There was no way to read a workspace file, a generated chart or a CSV inside the app.
- **FIX-07 (lock)** — the old hook assumed `held` before the lock existed and asked for it exactly once with `ifAvailable: true`. A second tab got `other` and stayed read-only forever: `navigator.locks.query()` showed **no pending request**, so closing the owner tab did not hand the workspace over (before capture: second tab read-only, no queue entry; no automatic recovery without a reload).

## After — same sequence, same conditions

| Step | Runtime status | Turn | Tool errors | Checkpoint | Lock |
| --- | --- | --- | --- | --- | --- |
| boot | idle | 0 | 0 | — | held |
| M01 | completed | 1 | 0 | `1f1f4821-d2a3-…` | held |
| M02 | completed | 2 | 0 | `1f1f4821-e0d9-…` | held |
| M03 | completed | 3 | 0 | `1f1f4821-f1ce-…` | held |
| M04 | completed | 4 | 0 | `1f1f4822-125f-…` | held |
| click `data/sales-demo.csv` | completed | 4 | 0 | — | held · **File viewer tab opens**, CSV rendered as a 12-row table with header |
| M02 (turn 5) | completed | 5 | 0 | `1f1f4822-3065-…` | held |
| **M02 (turn 6)** | **completed** | **6** | **0** | `1f1f4822-4799-…` | held — the call **executes** (calculator → 1484) |
| new session | idle | 0 | 0 | — | held |
| M02 (new session) | completed | 1 | 0 | `1f1f4823-84ad-…` | held |

- Console/page errors across the whole run: **0**.
- Second tab opened in the same context: lock `contended`, composer and every write affordance disabled, read-only banner naming the cause, `pending` contains `runa-workspace-demo_workspace` (the request is queued, not dropped).
- Owner tab closed: second tab moves to `held` on its own — read-only badge and banner disappear, composer enabled, **no reload**.
- Responsive check (chat column width → bar height / overlaps / clipped / horizontal scroll): 280 → 44 px / 0 / 0 / 0; 320 → 44/0/0/0; 400 → 44/0/0/0; 480 → 44/0/0/0; 600 → 44/0/0/0; 720 → 44/0/0/0; 960 → 44/0/0/0.

## Failure modes that were *not* accepted as “done”

- A missing Stop button is not completion: every assertion reads the runtime status from the inspector state snapshot and the tool trace from the graph state.
- A new session or a reload is not a recovery path: the same-session turn-3 run must execute the call, and the corrupt-checkpoint case must fail closed instead of “working after a refresh”.
- A read-only tab is not “broken”: reading (history, preview, download, inspector, trace export, settings, workspace switch) must keep working — verified in LOCK-03.
