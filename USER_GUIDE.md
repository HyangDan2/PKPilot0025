# User guide

Rúna is an AI agent that runs in your browser. You bring an OpenAI-compatible
provider; the key stays in the tab and is gone when you close it.

## 1. Open the app

Go to `/PKPilot0025/app/` (or press **Launch application** on the landing page).
On first launch the six-step onboarding explains what runs where:

1. What Rúna is: a LangGraph agent in this tab, no server.
2. The key is memory-only; it disappears when the tab closes.
3. Workspace data lives in IndexedDB and can be removed by clearing site data.
4. How the graph decides to call tools (the model decides, not keywords).
5. Sensitive actions ask for approval.
6. Where to go next: samples or the tutorial.

You can skip onboarding and reopen it from **Settings → General → Restart**.

## 1a. Try the demo without an API key

Press **Try Demo — No API Key Required** on the landing page (or open
`/PKPilot0025/app/?mode=mock`). Mock Mode runs the same LangGraph graph, the same
eleven tools, the same IndexedDB workspace and the same checkpointer, but the
language model is simulated:

- a permanent banner reads **MOCK MODE — Simulated model, real runtime.**;
- the scenario bar offers twelve scenarios (M01–M12). Pick one, press
  **Use sample prompt**, then **Send**;
- **Reset demo workspace** deletes only demo files, sessions and checkpoints;
- **Export demo result** downloads the demo workspace as a ZIP;
- the inspector marks token usage **SIMULATED** and separates *simulated delay*
  from *real runtime time*;
- no API key is read and no request leaves the browser.

Switch back with the **Mock Mode / Real Mode** chip in the header. Switching
during a run asks first and cancels the run; completed checkpoints are kept. Your
provider profile and key are never touched by the switch.

## 2. Connect a provider

**Settings → AI Provider**:

| Field | Example | Notes |
| --- | --- | --- |
| Name | `OpenAI`, `LM Studio` | Label only |
| Base URL | `https://api.openai.com/v1` | `/chat/completions` is appended; a full endpoint is reduced to its root |
| Model ID | `gpt-4.1-mini` | Required |
| API key | `sk-…` | Memory only |

- **List models** calls `GET /models` and fills the model picker.
- **Test connection** checks reachability and shows latency.
- **Check capabilities** sends one streaming request and one small tool request,
  then reports streaming and tool calling separately.
- Readiness is separate: *not configured* → *needs key* → *not verified* →
  *ready*. **Not verified** still allows a run; the first call decides.

A local LLM server must send CORS headers for this origin. From an HTTPS page an
HTTP endpoint is blocked by the browser; use HTTPS or a TLS tunnel.

## 3. The screen

Desktop has three panels:

- **Left** — workspaces, sessions, file explorer, storage usage, samples.
  Drag the divider to resize; collapse with the header button.
- **Centre** — conversation, approvals, artifacts, composer.
- **Right** — runtime inspector: graph, timeline, tools, state, checkpoint.
  Drag its divider; collapse with the header icon.

Mobile uses drawers: **Workspace** and **Inspector** in the bottom dock. The
composer stays above the dock.

## 4. Ask for work

Type a request and press Enter (Shift+Enter for a new line). The agent decides
whether to answer directly or call tools. Examples:

- "What is (1280 × 1.15) + sqrt(144)?" → calculator
- "Read `notes/meeting-raw.txt`, summarise it and save `notes/summary.md`."
- "Analyse `data/sales-2026.csv` and chart monthly revenue."
- "Search the workspace for P1 and list the files."

While a run is active the send button becomes **Stop**. Stopping cancels the
request and keeps the partial trace; the session stays usable.

### Approvals

A dialog appears when a tool would overwrite a file, call an external host, or
touch sensitive data. It shows the tool, arguments and the reason. **Deny** is
always available. Approving applies only to that call; the decision is cleared
after the tools node. Text in a file or model output cannot approve anything.

### Artifacts

`create_chart` returns an SVG chart card in the conversation. Expand or collapse
it; the file is also saved under `charts/` in the workspace.

## 5. Workspace

- **Upload** a file (button or drag and drop). Text is stored as text; other
  types as `Blob`. Limit: 5 MB per file.
- **New folder**, rename and delete from the row menu / inline actions.
- **Download** a file from its row; **Export workspace (.zip)** in the workspace
  header.
- **Import** a ZIP exported by Rúna. Limits: 50 MB, 500 files; unsafe paths are
  rejected as a whole archive.
- **Storage** at the bottom of the sidebar shows usage. Clearing site data or
  browser storage pressure removes workspace data; export a ZIP for anything
  important.

## 6. Sessions and history

A session is one LangGraph thread. New session (+), rename/delete from the row.
The conversation is checkpointed after every step:

- Reload → the conversation comes back.
- Reload while the agent is working → a **Resume** card appears; finished tool
  calls are not repeated.
- Reload clears the API key. Enter it again before resuming.
- A damaged checkpoint shows a recovery card; start a new session. Workspace
  files remain.

## 7. Inspector

- **Graph** — compiled nodes and edges; active node highlighted; click a node for
  its status and duration.
- **Timeline** — real events with timestamps (graph start, node start/end, LLM
  request, stream start, tool call/result, checkpoint save, approval, completion).
- **Tools** — every call with arguments, result preview, duration and errors.
- **State** — channel values (message count, iterations, status).
- **Checkpoint** — id, save/restore duration, status. **Export trace (JSON)**
  downloads a redacted trace.

## 8. Samples and tutorial

**Samples** offers eight ready workspaces: blank, CSV analysis, meeting notes,
multi-step processing, chart studio, JSON toolkit, text cleanup and a permission
demonstration. Opening a sample creates its own workspace and puts its prompt in
the composer.

The **tutorial** (header ? icon) walks through sending a prompt, reading the
inspector and approving a write in a scratch workspace.

## 9. Appearance and language

Click the theme icon to cycle dark → light → system. **Settings → Language**
offers English, 한국어 and 日本語; the choice is stored locally. Assistant answers
and file contents are never translated automatically.

## 10. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| **API key required** | Enter the key again (reload clears it). |
| **CORS / unreachable** | The endpoint does not allow this origin. Enable CORS on the server or use a gateway that does. |
| **Mixed content** | HTTPS page + HTTP provider. Use HTTPS. |
| **Authentication failed** | Wrong key or the provider rejected it (401/403). |
| **Model not found** | The model id is not available to this key; use **List models**. |
| **Tool calling unsupported** | The model or endpoint rejects tools. Try a model with function calling. |
| **Timeout** | The provider did not answer before the request timeout. Retry or raise the timeout. |
| **Storage unavailable** | Private mode or blocked site data. Allow IndexedDB. |
| **Another tab is using this workspace** | This tab is read-only; close the other tab. |
| **Checkpoint cannot be restored** | Start a new session. Workspace files are untouched. |

Provider error messages are intentionally specific; the kind is also shown in
parentheses for support.
