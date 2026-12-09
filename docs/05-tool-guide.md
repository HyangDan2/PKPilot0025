# Tool development guide

Every tool is a `ToolDefinition` with a Zod input schema, a Zod output schema, a
permission class and an optional approval function. The OpenAI `tools` payload is
generated from the input schemas with `zodToJsonSchema` (Zod 4 native, draft-7).

```ts
export type ToolDefinition<I = any, O = any> = {
  name: string;
  title: string;
  description: string;
  permission: 'read' | 'write' | 'external';
  inputSchema: z.ZodType<I>;
  outputSchema: z.ZodType<O>;
  approvalReason?: (args: I, ctx: ToolContext) => string | null;
  execute(args: I, ctx: ToolContext): Promise<{ data: O; content: string; artifact?: ToolArtifact }>;
};
```

Return `content` is what the model reads; keep it compact and factual. `data` is
for the inspector and tests. `artifact` is rendered in the chat (currently only
charts).

## The eleven built-in tools

### 1. `calculator` — read

| Arg | Type | Notes |
| --- | --- | --- |
| `expression` | string | max 500 chars |

Recursive-descent parser: `+ - * / % ^`, parentheses, unary minus, `sqrt abs
floor ceil round min max log exp sin cos tan`, `pi`/`e`. Rejects unknown
identifiers, division by zero, non-finite results, malformed syntax. No `eval`.

### 2. `datetime` — read

| Arg | Type | Notes |
| --- | --- | --- |
| `operation` | `now \| add \| diff \| format` | required |
| `date`, `to` | ISO string | optional; defaults to now |
| `amount` | number | add |
| `unit` | seconds…years | add/diff |
| `timeZone` | IANA | formatting |

Uses `Intl.DateTimeFormat` and UTC arithmetic; returns ISO, local, unix and
weekday.

### 3. `text_process` — read

| Arg | Type |
| --- | --- |
| `operation` | upper, lower, title, trim, length, word_count, line_count, split, join, replace, substring, slugify, count, search, sort_lines, unique_lines, reverse, truncate |
| `text` | string |
| `arg` / `arg2` | optional strings |
| `start` / `end` / `limit` | optional numbers |

Replacement is literal, never a regex; `$&` stays `$&`. Truncate appends `…` and
respects the limit.

### 4. `json_process` — read

| Arg | Type |
| --- | --- |
| `operation` | validate, get, keys, values, merge, stringify, flatten, length, pick |
| `json` | string |
| `path` | dot path (`items.0.name`) |
| `json2` | merge |
| `keys` | pick |

Merge ignores `__proto__`, `constructor` and `prototype`. Flatten expands arrays
with numeric segments.

### 5. `csv_analyze` — read

| Arg | Type |
| --- | --- |
| `csv` | string (max 2 MB) |
| `operation` | describe, head, unique, group_by |
| `column` | unique |
| `groupBy`, `valueColumn`, `aggregate` | group_by (count/sum/mean/min/max) |
| `limit` | positive int |

Handles quoted fields, escaped quotes and CRLF. `describe` reports count, type,
min/max/mean/sum for numeric columns.

### 6. `workspace_list_files` — read

`path` (optional prefix), `recursive` (default true). Returns folders and files
sorted by path.

### 7. `workspace_read_file` — read

`path` required. UTF-8 text only; binary is rejected. Truncates at 200 000 bytes
and sets `truncated`.

### 8. `workspace_write_file` — write

`path`, `content`, `overwrite` (default false). Creating a new file is allowed;
an existing path without `overwrite` fails with `permission_denied`, and with
`overwrite` the call requires approval.

### 9. `workspace_search` — read

`query`, optional `path`, `caseSensitive`, `limit`. Returns path, line number and
a snippet.

### 10. `http_request` — external

`method` (GET/POST/PUT/PATCH/DELETE/HEAD), `url`, `headers` (object), `body`,
`timeoutMs`, `maxBytes`.

Policy:
- http(s) only; no URL credentials.
- Private, loopback, link-local, `.local`, `.internal`, bare-integer IPv4 hosts
  are blocked outright.
- HTTPS page → HTTP target blocked as `mixed_content`.
- GET to an allowlisted host: no approval. Everything else: approval, with the
  method and host in the reason.
- Redirects are not followed; the body is capped; the response is redacted.

### 11. `create_chart` — write

`type` (line/bar/area/pie), `title`, `categories` (1–200), `series` (1–8, each
`{name, values}` of equal length), optional `xLabel`/`yLabel`. Renders a
standalone SVG (labels XML-escaped), saves `charts/<timestamp>-<slug>.svg` and a
`.json` spec, and returns an artifact for the chat.

## Adding a tool

1. New file in `src/tools/`, export the definition with all schemas.
2. Add it to `ALL_TOOLS` in `src/tools/index.ts`.
3. Add unit tests for valid input, invalid input, permission/approval and output.
4. If it writes or reaches the network, add an E2E approval case and update this
   document.
5. Run `npx tsc --noEmit`, `npm test`, and check the tool count assertion
   (exactly 11 until the product adds another).

## Rules

- No dynamic code execution (`eval`, `new Function`); a test scans these files.
- Validate all paths with `normalizePath`; never concatenate raw user paths.
- Respect `ctx.maxReadBytes` and `ctx.maxHttpBytes`.
- Never include a secret or Authorization header in `content`/`data`.
- Errors should be actionable: what was wrong, what is allowed.
- A tool failure is returned, not thrown away; the agent decides what next.
