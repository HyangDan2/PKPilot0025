# User manual

## First five minutes

1. Open `/PKPilot0025/app/`.
2. Complete or skip onboarding.
3. **Settings → AI Provider**: name, base URL, model id, key.
4. **Test connection** (optional) and close Settings.
5. Try a sample: **Samples → CSV data analysis → Open sample**, then send its
   prompt.

The key is gone when you reload; that is intentional. Keep it in a password
manager and paste it again.

## Demo without an API key

1. Open `/PKPilot0025/app/?mode=mock` (or press **Try Demo — No API Key Required**).
2. Choose a scenario in the Mock Mode bar (M01–M12) and press **Use sample prompt**.
3. Send it. The graph, tools, files and checkpoints are real; the model is simulated.
4. Inspect the run: mode is shown as **Mock Mode**, tokens as **SIMULATED**, and
   the inspector separates simulated streaming delay from real runtime time.
5. **Reset demo workspace** clears only the demo; **Export demo result** saves it.

Unsupported prompts are answered with the list of supported scenarios — Mock Mode
never invents a result. External HTTP is blocked in Mock Mode (`permission_denied`).
Switch back with the header chip; switching mid-run cancels the run after a confirmation.

## Choosing a provider

| Provider | Base URL | Notes |
| --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | Model must support tools |
| Azure-style gateway | your gateway root | Must follow OpenAI chat-completions |
| LM Studio / Ollama proxy | `http://localhost:…/v1` | Enable CORS; HTTPS pages cannot call HTTP |
| Pollinations | `https://text.pollinations.ai/openai` | Anonymous, rate-limited |
| Company gateway | provided root | May require extra headers; not supported yet |

If **List models** fails, type the model id manually.

## Workspaces

- A workspace is a folder tree plus its own sessions and checkpoints.
- The picker is in the header; create with **+**, rename/delete beside it.
- Upload: paperclip in the file panel or drag files onto the sidebar.
- Files: click a text file to preview; download from the row; delete/rename from
  the row actions.
- **Export workspace (.zip)** in the panel header; **Import** beside it.
- Storage usage is at the bottom. Export before clearing site data.

## Sessions

- **+** in Sessions creates a new thread.
- Titles are editable by renaming the session.
- Status dot: running (live), awaiting approval (amber), failed (red), idle.
- Reload restores the thread. A run interrupted by a reload shows **Resume**.
- **Regenerate** removes the last assistant answer and runs again.

## Approvals

You will see a dialog for:

- overwriting an existing file,
- an HTTP request to a host that is not allowlisted, or a non-GET request,
- tools marked sensitive.

The dialog shows the tool, arguments and why. Deny is always available. The
decision applies to that call only.

## Inspector

Use it to understand an answer:

- **Graph** — which node ran, what is active, durations.
- **Timeline** — every event in order.
- **Tools** — arguments, result preview, duration, errors.
- **State** — message count, iterations, status.
- **Checkpoint** — id, save/restore time; export a redacted trace.

## Mobile

- Bottom dock: Workspace, Chat, Inspector.
- The composer sits above the dock; drawers end above it.
- Long-press is not required anywhere; all actions are buttons.
- Landscape works; the layout switches at 900 px.

## Themes and language

- Theme button cycles dark → light → system.
- Settings → Language: English, 한국어, 日本語.
- The assistant answers in the language you write in; UI language does not
  translate model output.

## Samples

| Sample | What it demonstrates |
| --- | --- |
| Blank workspace | Start from nothing |
| CSV data analysis | read → csv_analyze → chart |
| Meeting notes | Summarise and write a file |
| Multi-step processing | read → write → search |
| Chart studio | Chart types and artifacts |
| JSON toolkit | Validate, query, merge |
| Text cleanup | Literal replacement, slugify |
| Permission demonstration | Overwrite and external HTTP approval |

## FAQ

**Does Rúna send my files anywhere?**
Only the text the model needs: messages, tool arguments and tool results. Files
are read locally; nothing is uploaded to an HD2Lab server (there isn't one).

**Can I use it offline?**
The shell starts offline (PWA). The model needs a network endpoint; a local model
can work on localhost if CORS permits.

**Where is the key stored?**
In memory for this tab. Reload clears it.

**Why did a tool ask for approval?**
It would overwrite a file or reach an external host.

**Why is the second tab read-only?**
Two tabs writing one workspace would race; Web Locks gives one writer.

**Why did the answer stop mid-sentence?**
The provider stream ended or the run hit the timeout. Check the error card and
the inspector timeline.

**Can I delete everything?**
Settings → Data & Privacy → clear all data, or clear site data in the browser.
Export first if you need a copy.
