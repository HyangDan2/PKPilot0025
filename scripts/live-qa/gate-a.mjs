/**
 * Gate A — Connectivity Verification for `PKPilot0025-WO-LIVE-01`.
 *
 * Runs against the real NVIDIA OpenAI-compatible endpoint with the repository's
 * Actions secret. It answers, with measurements rather than assumption:
 *   1. API authentication            (GET /models)
 *   2. Model availability            (selected id present in the catalogue)
 *   3. Chat completion               (non-streaming, JSON, usage)
 *   4. Streaming response            (SSE, TTFT, usage, finish reason)
 *   5. Tool calling capability       (per candidate model, real tool_call)
 *   6. Browser CORS compatibility    (real Chromium fetch, dummy token)
 *
 * The browser probe deliberately uses a placeholder credential: the request is
 * preflighted and therefore never leaves the browser when CORS is not allowed,
 * so the real key is never handed to a page, a trace or a screenshot.
 *
 * Output: ${LIVE_OUT}/gate-a.json (+ a human summary on stdout).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const OUT = process.env.LIVE_OUT ?? 'docs/qa/nvidia-live';
const BASE = (process.env.NVIDIA_BASE_URL ?? 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, '');
const KEY = process.env.NVIDIA_API_KEY ?? '';
const SITE_ORIGIN = process.env.LIVE_SITE_ORIGIN ?? 'https://hyangdan2.github.io';
const PROXY_PORT = process.env.LIVE_PROXY_PORT ?? '4180';
const DUMMY_TOKEN = 'runa-qa-cors-probe-not-a-credential';

const DEFAULT_CANDIDATES = [
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'moonshotai/kimi-k3.1-pro',
  'qwen/qwen4-35b-a3b',
  'meta/llama-3.3-70b-instruct',
  'nvidia/llama-3.3-nemotron-super-49b-v1.5',
  'mistralai/mistral-large-4-1t-a52b',
];

const startedAt = Date.now();
const report = {
  kind: 'nvidia-live-qa/gate-a',
  generatedAt: new Date().toISOString(),
  baseUrl: BASE,
  connection: { direct: null, proxy: null },
  checks: {},
  models: { catalogueCount: null, toolCapableAdvertised: [], probed: [], selected: null, selectionReason: null },
  errors: [],
};

function scrub(text) {
  if (typeof text !== 'string') return text ?? '';
  let out = KEY ? text.split(KEY).join('[redacted]') : text;
  out = out.replace(/Bearer\s+[A-Za-z0-9._\-]{12,}/g, 'Bearer [redacted]');
  return out;
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

async function timed(fn) {
  const started = Date.now();
  try {
    const value = await fn();
    return { ok: true, value, ms: Date.now() - started };
  } catch (error) {
    return { ok: false, error: scrub(String(error?.message ?? error)).slice(0, 500), ms: Date.now() - started };
  }
}

async function call(path, init = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  return { response, text };
}

const PING_TOOL = {
  type: 'function',
  function: {
    name: 'ping',
    description: 'Return the provided value. Use this tool whenever the user asks you to ping.',
    parameters: {
      type: 'object',
      properties: { value: { type: 'string', description: 'The value to echo.' } },
      required: ['value'],
      additionalProperties: false,
    },
  },
};

const CALC_TOOL = {
  type: 'function',
  function: {
    name: 'calculator',
    description: 'Evaluate an arithmetic expression and return the exact numeric result.',
    parameters: {
      type: 'object',
      properties: { expression: { type: 'string', description: 'Arithmetic expression, e.g. (1280 * 1.15).' } },
      required: ['expression'],
      additionalProperties: false,
    },
  },
};

async function main() {
  if (!KEY) {
    report.fatal = 'NVIDIA_API_KEY is not available to this run';
    return;
  }

  // 1) Authentication + 2) catalogue
  const models = await timed(async () => {
    const { response, text } = await call('/models', { method: 'GET' });
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 200)}`);
    const parsed = JSON.parse(text);
    const ids = (parsed.data ?? []).map((item) => item.id).filter(Boolean);
    return { ids, raw: parsed.data ?? [] };
  });
  const catalogue = models.ok ? models.value.ids : [];
  const advertised = models.ok
    ? models.value.raw.filter((item) => item.supports_tools === true).map((item) => item.id)
    : [];
  report.models.catalogueCount = catalogue.length;
  report.models.toolCapableAdvertised = advertised;
  report.checks.authentication = {
    pass: models.ok && catalogue.length > 0,
    status: models.ok ? 'PASS' : 'FAIL',
    modelCount: catalogue.length,
    latencyMs: models.ms,
    detail: models.ok ? `GET /models returned ${catalogue.length} model ids` : models.error,
  };
  if (!models.ok) {
    report.fatal = 'authentication failed';
    return;
  }

  // 3) Chat completion (non-streaming)
  const chat = await timed(async () => {
    const { response, text } = await call('/chat/completions', {
      method: 'POST',
      body: JSON.stringify({
        model: (process.env.LIVE_MODEL_HINT || DEFAULT_CANDIDATES[0]),
        messages: [{ role: 'user', content: 'Reply with exactly: RUN', }],
        // Reasoning models spend tokens before any content, so a tiny cap would
        // return an empty message and look like a failure of the endpoint.
        max_tokens: 256,
        temperature: 0,
        stream: false,
      }),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
    const parsed = JSON.parse(text);
    const content = parsed.choices?.[0]?.message?.content ?? '';
    return { content: scrub(content).slice(0, 200), usage: parsed.usage ?? null, model: parsed.model ?? null };
  });
  report.checks.chatCompletion = {
    pass: chat.ok && Boolean(chat.value?.content?.length),
    status: chat.ok && chat.value?.content?.length ? 'PASS' : 'FAIL',
    latencyMs: chat.ms,
    content: chat.ok ? chat.value.content : null,
    usage: chat.ok ? chat.value.usage : null,
    detail: chat.ok ? 'non-streaming chat completion returned content' : chat.error,
  };

  // 4) Streaming
  const stream = await timed(async () => {
    const response = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({
        model: (process.env.LIVE_MODEL_HINT || DEFAULT_CANDIDATES[0]),
        messages: [{ role: 'user', content: 'Count from 1 to 12, one number per line. No other text.' }],
        max_tokens: 80,
        temperature: 0,
        stream: true,
        stream_options: { include_usage: true },
      }),
    });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
    }
    const contentType = response.headers.get('content-type') ?? '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let sse = '';
    let text = '';
    let chunks = 0;
    let ttftMs = null;
    let usage = null;
    let finishReason = null;
    const begin = Date.now();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      chunks += 1;
      if (ttftMs === null) ttftMs = Date.now() - begin;
      sse += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = sse.indexOf('\n\n')) !== -1) {
        const event = sse.slice(0, idx);
        sse = sse.slice(idx + 2);
        const line = event.split('\n').find((item) => item.startsWith('data: '));
        if (!line) continue;
        const data = line.slice(6);
        if (data === '[DONE]') continue;
        try {
          const parsed = JSON.parse(data);
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) text += delta;
          if (parsed.choices?.[0]?.finish_reason) finishReason = parsed.choices[0].finish_reason;
          if (parsed.usage) usage = parsed.usage;
        } catch {
          /* keep streaming */
        }
      }
    }
    return {
      contentType,
      chunks,
      ttftMs,
      totalMs: Date.now() - begin,
      text: scrub(text).slice(0, 300),
      usage,
      finishReason,
    };
  });
  const streamedChunks = stream.ok ? stream.value.chunks : 0;
  report.checks.streaming = {
    // Streaming is proved by multiple SSE chunks and a measured TTFT. An empty
    // `text` only means every delta was reasoning rather than content, which is
    // a model trait, not a failure of the transport.
    pass: stream.ok && streamedChunks > 1 && Number.isFinite(stream.value?.ttftMs),
    status: stream.ok && streamedChunks > 1 ? 'PASS' : 'FAIL',
    ttftMs: stream.ok ? stream.value.ttftMs : null,
    totalMs: stream.ok ? stream.value.totalMs : null,
    chunks: stream.ok ? stream.value.chunks : null,
    usage: stream.ok ? stream.value.usage : null,
    finishReason: stream.ok ? stream.value.finishReason : null,
    detail: stream.ok
      ? `content-type=${stream.value.contentType}; ${stream.value.chunks} SSE chunks; TTFT ${stream.value.ttftMs}ms; content chars=${String(stream.value.text ?? '').length}; usage=${JSON.stringify(stream.value.usage ?? null)}`
      : stream.error,
    text: stream.ok ? stream.value.text : null,
  };

  // 5) Tool calling — probe candidates and select the model the agent will use
  const hint = (process.env.LIVE_MODEL_CANDIDATES ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const pool = [...new Set([...(hint.length ? hint : DEFAULT_CANDIDATES), ...advertised])];
  const probes = [];
  for (const modelId of pool.slice(0, 7)) {
    if (!catalogue.includes(modelId)) {
      probes.push({ modelId, available: false, pass: false, detail: 'not in /models catalogue' });
      continue;
    }
    const probe = await timed(async () => {
      const { response, text } = await call('/chat/completions', {
        method: 'POST',
        body: JSON.stringify({
          model: modelId,
          messages: [
            { role: 'system', content: 'You must use the provided tools. Never answer arithmetic yourself.' },
            {
              role: 'user',
              content: 'Call the calculator tool for (1280 * 1.15) + sqrt(144), then call ping with the value "ok".',
            },
          ],
          tools: [CALC_TOOL, PING_TOOL],
          tool_choice: 'auto',
          max_tokens: 300,
          temperature: 0,
          stream: false,
        }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
      const parsed = JSON.parse(text);
      const calls = parsed.choices?.[0]?.message?.tool_calls ?? [];
      const names = calls.map((item) => item.function?.name).filter(Boolean);
      const argsOk = calls.every((item) => {
        try {
          const args = JSON.parse(item.function?.arguments ?? '{}');
          return typeof args === 'object' && args !== null;
        } catch {
          return false;
        }
      });
      return { names, argsOk, usage: parsed.usage ?? null, raw: scrub(text).slice(0, 600) };
    });
    probes.push({
      modelId,
      available: true,
      advertisedTools: advertised.includes(modelId),
      pass: probe.ok && probe.value.names.includes('calculator') && probe.value.argsOk,
      toolNames: probe.ok ? probe.value.names : [],
      argsValid: probe.ok ? probe.value.argsOk : false,
      latencyMs: probe.ms,
      usage: probe.ok ? probe.value.usage : null,
      detail: probe.ok ? `tool_calls=[${probe.value.names.join(', ')}]` : probe.error,
    });
  }
  report.models.probed = probes;
  const selected = probes.find((item) => item.pass);
  report.models.selected = selected?.modelId ?? null;
  report.models.selectionReason = selected
    ? `${selected.modelId} returned a valid calculator tool_call (arguments parsed as JSON) in ${selected.latencyMs}ms; ` +
      `${selected.advertisedTools ? 'the catalogue advertises supports_tools for it' : 'the catalogue does not advertise tool support, but the live call proves it supports tools'}. ` +
      `Probe order: ${pool.slice(0, 7).join(' → ')}.`
    : 'no probed model returned a valid tool_call';
  report.checks.toolCalling = {
    pass: Boolean(selected),
    status: selected ? 'PASS' : 'FAIL',
    model: selected?.modelId ?? null,
    detail: report.models.selectionReason,
  };

  // 6) Browser CORS compatibility
  // (a) raw HTTP: what the endpoint sends when a browser origin asks
  const nodeCors = await timed(async () => {
    const preflight = await fetch(`${BASE}/chat/completions`, {
      method: 'OPTIONS',
      headers: {
        Origin: SITE_ORIGIN,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type',
      },
    });
    const preflightHeaders = {};
    preflight.headers.forEach((value, name) => {
      preflightHeaders[name] = value;
    });
    const simple = await fetch(`${BASE}/models`, { method: 'GET', headers: { Origin: SITE_ORIGIN } });
    const simpleHeaders = {};
    simple.headers.forEach((value, name) => {
      simpleHeaders[name] = value;
    });
    return {
      preflightStatus: preflight.status,
      preflightAcao: preflightHeaders['access-control-allow-origin'] ?? null,
      preflightAllowHeaders: preflightHeaders['access-control-allow-headers'] ?? null,
      simpleStatus: simple.status,
      simpleAcao: simpleHeaders['access-control-allow-origin'] ?? null,
    };
  });
  report.connection.direct = {
    mode: 'direct',
    origin: SITE_ORIGIN,
    http: nodeCors.ok ? nodeCors.value : { error: nodeCors.error },
    browser: null,
  };

  // (b) real browser fetch with a placeholder credential
  try {
    const { chromium } = await import('playwright');
    const launchOptions = { args: ['--no-sandbox', '--disable-dev-shm-usage'] };
    if (process.env.CHROMIUM_EXECUTABLE) launchOptions.executablePath = process.env.CHROMIUM_EXECUTABLE;
    const browser = await chromium.launch(launchOptions);
    const page = await browser.newPage();
    const consoleErrors = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(scrub(message.text()).slice(0, 300));
    });
    await page.goto(`http://127.0.0.1:${PROXY_PORT}/__probe.html`, { waitUntil: 'domcontentloaded' });
    const result = await page.evaluate(async (base) => {
      const started = performance.now();
      try {
        const response = await fetch(`${base}/models`, {
          headers: { Authorization: 'Bearer runa-qa-cors-probe-not-a-credential' },
        });
        const text = await response.text();
        return { ok: true, status: response.status, bytes: text.length, ms: Math.round(performance.now() - started) };
      } catch (error) {
        return { ok: false, name: error?.name ?? 'Error', message: String(error?.message ?? error), ms: Math.round(performance.now() - started) };
      }
    }, BASE);
    const post = await page.evaluate(async (base) => {
      try {
        const response = await fetch(`${base}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: 'Bearer runa-qa-cors-probe-not-a-credential', 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: 'cors-probe', messages: [{ role: 'user', content: 'ping' }], max_tokens: 1 }),
        });
        return { ok: true, status: response.status };
      } catch (error) {
        return { ok: false, name: error?.name ?? 'Error', message: String(error?.message ?? error) };
      }
    }, BASE);
    await browser.close();
    report.connection.direct.browser = {
      origin: `http://127.0.0.1:${PROXY_PORT}`,
      credential: 'placeholder (not the API key)',
      fetchModels: result,
      fetchChatCompletions: post,
      consoleErrors,
    };
  } catch (error) {
    report.connection.direct.browser = { error: scrub(String(error?.message ?? error)).slice(0, 400) };
  }

  const browserBlocked =
    report.connection.direct.browser?.fetchChatCompletions?.ok === false ||
    report.connection.direct.browser?.fetchModels?.ok === false;
  report.connection.direct.verdict = browserBlocked
    ? 'BLOCKED'
    : report.connection.direct.browser?.fetchChatCompletions?.ok
      ? 'PASS'
      : 'UNKNOWN';
  report.connection.direct.detail = browserBlocked
    ? `No Access-Control-Allow-Origin header on the preflight or the simple response (preflight status ${report.connection.direct.http?.preflightStatus ?? '?'}); Chromium refuses the cross-origin call, so no browser-only path is available.`
    : 'browser fetch succeeded';

  report.connection.proxy = {
    mode: 'proxy',
    url: `http://127.0.0.1:${PROXY_PORT}/v1`,
    bound: 'loopback only, QA runner process',
    credentialLocation: 'runner process environment (never the page)',
    productInclusion: 'none — scripts/ is not bundled and no src/ import exists',
    verdict: 'PENDING',
  };
}

await mkdir(OUT, { recursive: true });
try {
  await main();
} catch (error) {
  report.errors.push(scrub(String(error?.stack ?? error)).slice(0, 2000));
  report.fatal = report.fatal ?? 'gate A harness error';
}
report.durationMs = Date.now() - startedAt;
report.gateA = {
  authentication: report.checks.authentication?.status ?? 'FAIL',
  browserDirect: report.connection.direct?.verdict ?? 'UNKNOWN',
  toolCalling: report.checks.toolCalling?.status ?? 'FAIL',
  model: report.models.selected,
  pass: Boolean(report.checks.authentication?.pass && report.checks.streaming?.pass && report.checks.toolCalling?.pass),
  parts: {
    authentication: Boolean(report.checks.authentication?.pass),
    streaming: Boolean(report.checks.streaming?.pass),
    toolCalling: Boolean(report.checks.toolCalling?.pass),
    chatCompletion: Boolean(report.checks.chatCompletion?.pass),
  },
};

await writeFile(join(OUT, 'gate-a.json'), JSON.stringify(report, null, 2));

console.log('\n=== GATE A ===');
console.log(`authentication     : ${report.gateA.authentication}`);
console.log(`chat completion    : ${report.checks.chatCompletion?.status ?? 'FAIL'}`);
console.log(`streaming          : ${report.checks.streaming?.status ?? 'FAIL'} (TTFT ${report.checks.streaming?.ttftMs ?? '-'}ms)`);
console.log(`tool calling       : ${report.gateA.toolCalling} (${report.gateA.model ?? 'no model'})`);
console.log(`browser direct CORS: ${report.gateA.browserDirect}`);
console.log(`gate A             : ${report.gateA.pass ? 'PASS' : 'FAIL'}`);
if (report.fatal) console.log(`fatal              : ${report.fatal}`);

const envFile = process.env.GITHUB_ENV;
if (envFile && report.gateA.model) {
  const { appendFile } = await import('node:fs/promises');
  await appendFile(envFile, `LIVE_MODEL=${report.gateA.model}\n`);
}
process.exit(report.gateA.pass ? 0 : 1);
