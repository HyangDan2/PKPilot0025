# Provider integration guide

Rúna speaks the OpenAI chat-completions protocol. It does not use the vendor SDK,
so the request is visible and the browser bundle stays small.

## Endpoint

```
POST {baseUrl}/chat/completions
Authorization: Bearer <key>
Content-Type: application/json
```

`normalizeBaseUrl` accepts:

- `https://api.openai.com/v1`
- `https://api.openai.com/v1/`
- `https://api.openai.com/v1/chat/completions` → reduced to `…/v1`
- `https://gateway.example.com/openai` → used as-is
- `http://localhost:1234/v1` → blocked when the page is HTTPS

Rejected: non-http(s) schemes, empty strings.

## Request

```json
{
  "model": "gpt-4.1-mini",
  "messages": [
    { "role": "system", "content": "…" },
    { "role": "user", "content": "…" },
    { "role": "assistant", "content": "", "tool_calls": [
      { "id": "call_1", "type": "function", "function": { "name": "calculator", "arguments": "{\"expression\":\"2+2\"}" } }
    ]},
    { "role": "tool", "tool_call_id": "call_1", "name": "calculator", "content": "…" }
  ],
  "tools": [ { "type": "function", "function": { "name": "…", "description": "…", "parameters": { "type": "object", "properties": {}, "required": [] } } } ],
  "stream": true,
  "stream_options": { "include_usage": true },
  "temperature": 0.2
}
```

Content blocks are flattened to text; the system prompt is always first.

## Streaming

`SSEDecoder` handles chunk splits, CRLF, comments and multi-line `data:` fields.
For each event:

- `choices[0].delta.content` → text chunk + `handleLLMNewToken`.
- `choices[0].delta.tool_calls[index]` → buffer by index; id/name may arrive in
  the first fragment, arguments in later fragments.
- `finish_reason` → final chunk; `usage` → `usage_metadata`.
- `data: [DONE]` → end.
- `choices: []` with usage (some gateways) is accepted.

The final `AIMessageChunk` carries complete `tool_calls`, never partial JSON.

## Capability probe

`probeCapabilities({baseUrl, apiKey, modelId})` returns:

| Field | Values | Method |
| --- | --- | --- |
| `streaming` | supported / unsupported / unknown | one short `stream:true` call; 400 mentioning stream → unsupported |
| `toolCalling` | supported / unknown | one small request with a single `probe` tool; a `tool_calls` response → supported; text with no call → unknown |
| `latencyMs` | number | measured |
| `detail` | string | human-readable |

The probe is user initiated (Settings → **Check capabilities**) and never run on
page load.

## Readiness

| State | Meaning | Send allowed |
| --- | --- | --- |
| `not_configured` | No provider profile | no |
| `needs_key` | Profile exists, no key in memory | no |
| `unverified` | Key present, no probe | **yes** |
| `ready` | Probe reported streaming and tool support | yes |
| `failed` | Last connection test failed | no (after a failure) |

Registration, connection and capability are separate so a model that fails the
tool probe can still be used for chat.

## Error taxonomy

| Kind | Trigger | UI message |
| --- | --- | --- |
| `authentication` | 401 / 403 | Authentication failed |
| `invalid_model` | 404 model, 400 "model does not exist" | Model not found |
| `cors` | fetch TypeError (CORS/DNS heuristic) | Browser blocked the request (CORS) |
| `network` | fetch TypeError, non-timeout | Request blocked or unreachable |
| `rate_limit` | 429 | Rate limited |
| `unsupported_capability` | 400 stream/tools unsupported | Endpoint does not support streaming/tools |
| `provider_timeout` | 408 / 504 / request timeout | Provider did not answer before the timeout |
| `mixed_content` | HTTPS page + HTTP base URL | Mixed content blocked |
| `server` | 5xx | Provider server error |
| `invalid_request` | 400 other / malformed config | Invalid request |
| `missing_key` | no key at send | API key required |
| `aborted` | user stop | (no error card) |

The CORS/network split is a documented heuristic: browsers do not expose the
difference. HTTP status classes are exact.

## Key handling

`getApiKey` is called at each request. The key is not copied into the model
instance, not written to settings, not included in traces. `redact()` removes it
from error messages and exports.

## Examples

**OpenAI**

```
Base URL: https://api.openai.com/v1
Model:    gpt-4.1-mini
```

**Local LM Studio**

```
Base URL: http://localhost:1234/v1   (page must be http, or use a tunnel)
Model:    the id shown by /v1/models
CORS:     enable in the server
```

**Pollinations (used for real-model QA)**

```
Base URL: https://text.pollinations.ai/openai
Model:    openai
Key:      any non-empty string (anonymous tier ignores it)
```

## Troubleshooting

- **List models returns 404** — the endpoint may not implement `/models`; enter
  the model id manually.
- **Tools never called** — check the capability probe; some models return text
  instead of a tool call. Try a model with function calling.
- **Streaming returns one big chunk** — the adapter still works; TTFT will equal
  total latency.
- **CORS on every call** — the server must allow the app origin and the
  `Authorization`/`Content-Type` headers, and answer OPTIONS.
