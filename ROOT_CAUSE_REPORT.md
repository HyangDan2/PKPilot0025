# Root Cause Report — WO-BNA-HF01

Scope: `UAT-01` control-bar layout, `UAT-02` mock runtime lifecycle, `UAT-03` file viewer, and `FIX-07` workspace lock / read-only recovery.

Every finding below was first reproduced (see `UAT_REPRODUCTION_REPORT.md`), then fixed at the layer that caused it, and is now covered by an automated check (`docs/qa/hf01-results.json`, `tests/e2e/hf01-*.spec.ts`, `tests/integration/hf01-turns.test.ts`).

---

## UAT-01 · Mock control bar had no container-aware layout

**Symptom.** The Mock control bar wrapped to two rows and clipped its own controls when the chat column was narrow, even at a wide window with the sidebar open. The scenario name and the Export/Reset labels were cut at the right edge.

**Cause.** The bar was laid out from the *viewport* (`@media (max-width: 900px)`), while its real constraint is the **chat column**, which the sidebar resizer changes independently of the viewport. Inside the bar, the flex children had no `min-width: 0`, the `<select>` kept its intrinsic option width, and the chevron was painted on top of the label instead of over reserved padding. There was no overflow affordance, so the only behaviour at narrow widths was “squeeze and clip”.

**Fix.**

- `.main-column` is now a CSS **container** (`container-type: inline-size; container-name: chat`).
- The bar responds with `@container chat` rules: ≥720 px full layout; 480–719 px summary hidden and secondary actions collapse to icon buttons; <480 px icon-only badge, flexible `<select>` and the secondary actions move into an accessible **overflow menu** (Escape closes, ArrowDown opens, focus returns to the trigger, `role="menu"`/`menuitem`).
- `min-width: 0` + `flex: 1 1 0%` on the growing tracks, `max-width` on the select, chevron absolutely positioned with `pointer-events: none` over 28 px of reserved padding, `title`/`aria-label` tooltips on every icon-only control.
- A sidebar drag now reflects immediately (container query) and the persisted width is the width the drag **ended** on (the old handler saved a stale value captured at pointer-down, so a resize snapped back).

**Verification.** `HF01-T16` (width matrix 280–960, DOM overlap/clipping/scroll detection), `HF01-T17` (overflow menu keyboard path), `HF01-T18` (sidebar resize + inspector collapse + 3 locales × 2 themes), `HF01-T19` (zoom 125 %/150 %).

---

## UAT-02 · Loop guard was session-scoped; readiness and run identity were implicit

**Symptom.** Running the same scenario a third time in one session refused the tool call (“Identical tool call repeated too many times”) although each individual run was legitimate. The run still reported `completed`, and only a new session or a reload appeared to “fix” it.

**Cause.** `tools_node` computed the duplicate guard against `state.toolTrace`, which is the **session-wide** trace (kept for the inspector and the trace export, accumulated by a `concat` reducer). There was no notion of a *turn* in the graph state, so the third identical call in a lifetime of the session always looked like loop abuse. `iterations` had already been reset per send for the same reason — the trace had not.

**Fix.**

- `AgentState` gains `turnId` / `turnStartedAt`; `ToolTraceEntry` records the `turnId` it belongs to.
- `AgentRuntime.send()` opens a new turn (`beginTurn()`: `turnId+1`, `iterations: 0`, approvals cleared) **before** the run; `regenerate()` does the same; **`resume()` deliberately does not** — an approval decision belongs to the turn that raised the breakpoint, so the guard keeps its scope across a checkpoint resume.
- The guard counts only `turnId === current` entries, and additionally refuses a tool-call **id** that already ran in this turn (tool-call identity, not just argument equality).
- A graph driven without the runtime derives the same identity from the conversation (human-message count), so the guarantee does not depend on the caller.

**Readiness / lifecycle corrections in the same area.**

| Defect | Correction |
| --- | --- |
| `ready` was set even when the restore threw (`setReady(true)` in the catch) | Explicit contract `initializing → ready / failed`; `ready` is never reported on a failed restore and a send is blocked (`restore.blocked`) |
| A send could be typed into a runtime that was still restoring | The composer is disabled while `initializing`, the send handler waits for `ready`, and a failed restore requires an explicit retry or a new session |
| A fast double-click on Send landed the second click on the **Stop** button and cancelled the run the user had just started | The Stop button keeps its place (so “is a run active?” stays readable) but ignores clicks for 600 ms after the run starts |
| `cancel()` left the UI in `running` until the abort unwound | New `cancelling` state between `running` and `cancelled` |
| Confirming a mode switch during a run switched after a fixed 3 s even if the run had not stopped | The switch waits for the runtime to report not-running and **refuses** the switch with a message if it will not stop |
| A run could report `completed` while the final checkpoint was still being written; an immediate reload then restored a mid-run snapshot (“Interrupted run found”) | The runtime waits for a checkpoint whose `next` is empty before reporting completion |
| Background `session.update` in a read-only tab threw an unhandled rejection | Guarded by the write policy and `.catch` — 0 console errors in the UAT capture |
| Two sessions could be created on first boot (the session effect ran twice and both saw an empty list) | Single-flight creation guard + wait for the lock outcome before the boot/session effects run |

**Verification.** `HF01-T01`…`T09` (readiness, 30 consecutive runs, double send, stop/resume, mode switch, corrupt checkpoint fail-closed), `tests/integration/hf01-turns.test.ts` (5 turns, in-turn guard, approval resume identity), full `vitest` 105/105.

---

## UAT-03 · Workspace files could not be opened

**Symptom.** Clicking a file name in the file tree did nothing. CSV/JSON/Markdown/images generated by tools could only be downloaded.

**Cause.** The file tree rendered the name as plain text (`<span>`), and the centre column had exactly one view (Chat). There was no read path from the workspace store to the centre area, no MIME dispatch, and no lifecycle for object URLs.

**Fix.**

- The file name is a button (`data-testid="file-open"`); the centre column is now **Chat ↔ File** tabs. Opening a file keeps the Chat mounted (history, draft, running state, scroll anchor) — switching back restores the draft (`HF01-T10` asserts the exact draft text survives).
- `FileViewer` reads **from IndexedDB at open time** (`getFile`, then a Blob), so a file a tool rewrote is shown as it is now, not as it was when the tree was listed.
- Read-only renderers per type: TXT/LOG text; MD → the app's sanitized Markdown renderer (code highlighting); JSON → pretty-printed; CSV/TSV → header + rows table (RFC-4180 quoting, row cap with an explicit count line); PNG/JPG/WEBP/GIF → `<img>` via object URL; SVG → **sanitized markup** (scripts, `foreignObject`, anchors, `use`/`image` references, event handlers and `href`/`xlink:href` removed) rendered inside an `<img>` blob, with a notice when anything was stripped; PDF → browser embed **plus** a download fallback; anything else → metadata + download.
- Lifecycle: object URLs revoked on close/unmount/change, 200 000-character preview limit with a “download for the rest” note, empty file, missing file (`This file is no longer in the workspace`), read error, copy-text and download actions.

**Verification.** `HF01-T10`…`T15`, including a hostile SVG (`onload`, `<script>`, `javascript:` link, external tracker) that neither executes nor survives into the DOM.

---

## FIX-07 · Workspace lock was a single unreliable attempt

**Symptom.** A second tab became read-only and never came back; a single tab could be read-only after a workspace/mode change; writes were possible for a moment before the lock existed.

**Cause.**

1. State started at `'held'` — the UI (and the storage layer) treated the workspace as owned **before** the lock was requested, so an early write was possible in a second tab.
2. `navigator.locks.request(name, { ifAvailable: true })` was used **once**. A `null` lock mapped to `'other'`, and there was no retry, no queue, and no notification when the holder went away — the tab stayed read-only until a reload.
3. Read-only was a UI-only flag: `workspaceStore` had no idea, so any code path that reached it (boot seeding, background session update, an upload) still wrote into a workspace owned by another tab.
4. Nothing distinguished “another tab owns it” from “a restore failed” or “this browser has no Web Locks”, and there was no way to see or retry the lock.

**Before / after (the lock a tab could observe).**

```
BEFORE                                   AFTER
                                        ACQUIRING ─▶ HELD ─▶ (change) ─▶ RELEASED
held  ← assumed before the request              │          │
  │                                             │          └─ runtime running? hold
  └─ request(ifAvailable)                       └─▶ CONTENDED ─▶ (holder leaves)
        ├─ lock  → held                              │            └─▶ REACQUIRING ─▶ HELD
        └─ null  → other  (final: no retry,   UNSUPPORTED · ERROR · RELEASED
                    no queue, reload only)
```

**Fix — lifecycle, not a flag.**

```
ACQUIRING ─▶ HELD ─▶ (workspace / mode change) ─▶ RELEASED ─▶ ACQUIRING …
    │          │
    │          └─▶ runtime still running ─▶ keep HELD, release after it stops
    └─▶ CONTENDED ─▶ (holder releases) ─▶ REACQUIRING ─▶ HELD
UNSUPPORTED (no Web Locks) · ERROR (request rejected)
```

- One queued `locks.request` (no `ifAvailable`) with an `AbortController`; a 120 ms grace window marks `contended` and the **same request stays queued**, so ownership transfers automatically when the holder closes the tab. Nothing is stolen and nothing is polled.
- Writes are refused until the state is `HELD` (`UNSUPPORTED` allows writes and says it is unprotected). The gate lives in `src/storage/writePolicy.ts` and is enforced by every mutating function of `workspaceStore` — the UI handler and the storage layer share one policy.
- Workspace/mode change aborts the pending request and releases the old lock **after** the runtime has stopped (`beforeRelease` barrier), and a generation token ignores late callbacks from the previous acquisition.
- The boot step waits for a settled lock state (`acquiring`/`released` are not “go”), and `?mode=mock` is applied in the initial settings state instead of after the first paint, so a first commit can no longer boot the wrong workspace or seed it before the lock exists (reproduced on a fresh profile: lock `acquiring → released → held`, demo workspace unseeded — now `acquiring → held`, 5 files seeded).
- Contention is *reported*, not *assumed*: a queued request polls `navigator.locks.query()` and is only marked `contended` when the lock is really held by another client. A slow first acquisition (cold load, service-worker install) used to be mistaken for contention and booted the tab read-only with an unseeded demo workspace — the production symptom that LOCK-15 now pins down.
- UI: the banner names the cause, offers **Retry connection**, shows the lock status detail (real lock name, owner/waiting, the last transitions) and a toast when the workspace is handed back automatically.
- Read-only keeps every read path: conversation history, file viewer/preview/download, inspector, trace export, settings, workspace switching. Write paths are disabled in the UI *and* blocked in storage: agent run, file changes, session create/delete, workspace data changes, Reset Demo, approval resume, imports, clear-data.

**Verification.** `LOCK-01`…`LOCK-15` with multiple pages in one browser context against real IndexedDB + Web Locks (including `navigator.locks.query()` assertions), plus LOCK-13 (no Web Locks → unsupported, writable, clearly unprotected) and LOCK-04/LOCK-11 (hand-over after the owner closes, even mid-run).

## What is deliberately unchanged

- Firefox and WebKit end-to-end runs are still **BLOCKED** in this container (browsers do not launch); they are not reported as PASS.
- Real-LLM runs are **not re-run** by this work order (no provider credentials here); the pre-existing `docs/qa/real-llm.json` result is left exactly as it was, and Mock Mode evidence is never substituted into that check.
- No file under `.github/workflows/` was touched in this work order.
