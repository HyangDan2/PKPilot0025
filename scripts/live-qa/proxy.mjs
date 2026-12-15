/**
 * QA-ONLY provider proxy for `PKPilot0025-WO-LIVE-01` (NVIDIA Live LLM verification).
 *
 * Why it exists: `integrate.api.nvidia.com` does not send
 * `Access-Control-Allow-Origin`, so a browser tab cannot call it directly
 * (measured by Gate A). This proxy runs *inside the QA runner*, on
 * 127.0.0.1 only, and injects the credential server-side so the API key is
 * never present in the browser, in the page DOM, in a Playwright trace or in
 * any screenshot.
 *
 * It is not part of the product: `scripts/` is not bundled by Vite, nothing in
 * `src/` imports it, and nothing is published. Every result produced through it
 * is classified "proxy-assisted" in the QA report.
 *
 * Guarantees:
 *  - refuses to start without NVIDIA_API_KEY
 *  - binds 127.0.0.1 only (never 0.0.0.0)
 *  - never logs the Authorization header, the API key or request/response bodies
 *  - CORS headers are returned only for loopback origins
 *  - hard caps on request count and wall-clock time (no runaway spend)
 */
import { createServer } from 'node:http';
import { writeFile } from 'node:fs/promises';

const KEY = process.env.NVIDIA_API_KEY ?? '';
const UPSTREAM = (process.env.NVIDIA_BASE_URL ?? 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, '');
const PORT = Number(process.env.LIVE_PROXY_PORT ?? 4180);
const MAX_CALLS = Number(process.env.LIVE_MAX_CALLS ?? 500);
const MAX_MS = Number(process.env.LIVE_MAX_MS ?? 40 * 60_000);
const REQUEST_TIMEOUT_MS = Number(process.env.LIVE_REQUEST_TIMEOUT_MS ?? 150_000);
const SUMMARY_FILE = process.env.LIVE_PROXY_SUMMARY ?? '';

if (!KEY) {
  console.error('[proxy] NVIDIA_API_KEY is not set; refusing to start');
  process.exit(2);
}

const startedAt = Date.now();
const calls = [];
let seq = 0;
let stopped = false;

const KEY_LENGTHS = new Set([KEY.length]);
function scrub(text) {
  if (typeof text !== 'string' || !text) return text;
  let out = text.split(KEY).join('[redacted]');
  // Any long bearer-looking token is masked too, in case a provider echoes one.
  out = out.replace(/Bearer\s+[A-Za-z0-9._\-]{12,}/g, 'Bearer [redacted]');
  return out;
}

function loopbackOrigin(origin) {
  if (!origin) return null;
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin) ? origin : null;
}

function corsHeaders(req) {
  const allowed = loopbackOrigin(req.headers.origin ?? '');
  if (!allowed) return {};
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body, null, 2);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(payload);
}

function totals() {
  const usage = calls.reduce(
    (acc, call) => {
      acc.prompt += call.promptTokens ?? 0;
      acc.completion += call.completionTokens ?? 0;
      acc.total += call.totalTokens ?? 0;
      return acc;
    },
    { prompt: 0, completion: 0, total: 0 },
  );
  const latencies = calls.filter((call) => call.status === 200).map((call) => call.ms);
  const ttfts = calls.map((call) => call.ttftMs).filter((value) => typeof value === 'number');
  return {
    requests: calls.length,
    usage,
    errors: calls.filter((call) => call.status !== 200).length,
    rateLimited: calls.filter((call) => call.status === 429 || call.status === 402 || call.status === 403).length,
    latency: { samples: latencies.length, min: Math.min(...latencies, Infinity), max: Math.max(...latencies, -Infinity) },
    ttft: { samples: ttfts.length },
    upstream: UPSTREAM,
    bound: `127.0.0.1:${PORT}`,
    startedAt,
    now: Date.now(),
  };
}

/** Extracts provider-reported usage from an SSE or JSON body without keeping it. */
function usageFrom(text) {
  const found = [];
  const re = /"usage"\s*:\s*\{[^}]*\}/g;
  let match;
  while ((match = re.exec(text)) !== null) found.push(match[0]);
  return found;
}

function parseUsage(fragment) {
  try {
    const obj = JSON.parse(`{${fragment}}`);
    const u = obj.usage ?? {};
    const prompt = u.prompt_tokens ?? u.input_tokens ?? 0;
    const completion = u.completion_tokens ?? u.output_tokens ?? 0;
    const total = u.total_tokens ?? prompt + completion;
    if (!total && !prompt && !completion) return null;
    return { promptTokens: prompt, completionTokens: completion, totalTokens: total };
  } catch {
    return null;
  }
}

async function handleUpstream(req, res, bodyBuffer) {
  if (Date.now() - startedAt > MAX_MS) {
    sendJson(res, 429, { error: { message: 'QA proxy wall-clock budget exhausted', type: 'qa_proxy_budget' } });
    return;
  }
  if (calls.length >= MAX_CALLS) {
    sendJson(res, 429, { error: { message: `QA proxy call budget exhausted (${MAX_CALLS})`, type: 'qa_proxy_budget' } });
    return;
  }

  let parsedBody = null;
  if (bodyBuffer.length) {
    try {
      parsedBody = JSON.parse(bodyBuffer.toString('utf8'));
    } catch {
      parsedBody = null;
    }
  }

  const record = {
    n: ++seq,
    at: Date.now(),
    method: req.method,
    path: (req.url ?? '').split('?')[0],
    model: typeof parsedBody?.model === 'string' ? parsedBody.model : null,
    stream: parsedBody?.stream === true,
    toolCount: Array.isArray(parsedBody?.tools) ? parsedBody.tools.length : 0,
    status: 0,
    ms: 0,
    ttftMs: null,
    bytes: 0,
    promptTokens: null,
    completionTokens: null,
    totalTokens: null,
    error: null,
  };
  calls.push(record);

  const path = (req.url ?? '/').replace(/^\/v1/, '');
  const target = `${UPSTREAM}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('qa proxy request timeout')), REQUEST_TIMEOUT_MS);
  const started = Date.now();

  try {
    const upstream = await fetch(target, {
      method: req.method,
      headers: {
        Authorization: `Bearer ${KEY}`,
        'Content-Type': req.headers['content-type'] ?? 'application/json',
        Accept: req.headers.accept ?? (record.stream ? 'text/event-stream' : 'application/json'),
        'User-Agent': 'runa-live-qa-proxy/1.0',
      },
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : bodyBuffer,
      signal: controller.signal,
    });
    record.status = upstream.status;

    const outHeaders = {
      'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
      'Cache-Control': 'no-store',
      ...corsHeaders(req),
    };
    res.writeHead(upstream.status, outHeaders);

    const contentType = upstream.headers.get('content-type') ?? '';
    if (!upstream.body) {
      res.end();
      record.ms = Date.now() - started;
      return;
    }

    if (contentType.includes('text/event-stream')) {
      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      let sse = '';
      let textAll = '';
      let firstByte = true;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        if (firstByte) {
          record.ttftMs = Date.now() - started;
          firstByte = false;
        }
        record.bytes += value.length;
        res.write(value);
        sse += decoder.decode(value, { stream: true });
        // Keep only the unconsumed tail; scan complete events for usage.
        let idx;
        while ((idx = sse.indexOf('\n\n')) !== -1) {
          const event = sse.slice(0, idx);
          sse = sse.slice(idx + 2);
          const line = event.split('\n').find((item) => item.startsWith('data: '));
          if (!line) continue;
          const data = line.slice(6);
          if (data === '[DONE]') continue;
          if (textAll.length < 400_000) textAll += data;
          for (const fragment of usageFrom(`{${data}}`)) {
            const usage = parseUsage(fragment);
            if (usage) {
              record.promptTokens = usage.promptTokens;
              record.completionTokens = usage.completionTokens;
              record.totalTokens = usage.totalTokens;
            }
          }
        }
        if (sse.length > 200_000) sse = sse.slice(-10_000);
      }
      res.end();
    } else {
      const arrayBuffer = await upstream.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      record.bytes = buffer.length;
      record.ttftMs = Date.now() - started;
      if (upstream.status !== 200) {
        // Keep only a short, scrubbed error summary for the QA report.
        record.error = scrub(buffer.toString('utf8')).slice(0, 400);
      }
      const text = buffer.toString('utf8');
      for (const fragment of usageFrom(`{${text}}`)) {
        const usage = parseUsage(fragment);
        if (usage) {
          record.promptTokens = usage.promptTokens;
          record.completionTokens = usage.completionTokens;
          record.totalTokens = usage.totalTokens;
        }
      }
      res.end(buffer);
    }
    record.ms = Date.now() - started;
    console.log(
      `[proxy] #${record.n} ${record.method} ${record.path} model=${record.model ?? '-'} stream=${record.stream} status=${record.status} ${record.ms}ms ttft=${record.ttftMs ?? '-'} tokens=${record.totalTokens ?? '-'}`,
    );
  } catch (error) {
    record.ms = Date.now() - started;
    record.status = record.status || 502;
    record.error = scrub(String(error?.message ?? error)).slice(0, 300);
    if (!res.headersSent) {
      sendJson(res, 502, { error: { message: `QA proxy upstream failure: ${record.error}`, type: 'qa_proxy_upstream' } });
    } else {
      res.end();
    }
    console.log(`[proxy] #${record.n} ${record.method} ${record.path} FAILED ${record.error}`);
  } finally {
    clearTimeout(timer);
  }
}

const server = createServer((req, res) => {
  const url = req.url ?? '/';
  const origin = req.headers.origin ?? null;

  if (req.method === 'OPTIONS') {
    const headers = corsHeaders(req);
    res.writeHead(200, headers);
    res.end();
    return;
  }

  if (url === '/__stats') {
    sendJson(res, 200, { ...totals(), calls });
    return;
  }
  if (url === '/__reset' && req.method === 'POST') {
    calls.length = 0;
    seq = 0;
    sendJson(res, 200, { ok: true, calls: 0, at: Date.now() });
    return;
  }
  if (url === '/__probe.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><meta charset="utf-8"><title>Rúna live QA CORS probe</title><p>loopback QA page</p>');
    return;
  }

  const chunks = [];
  let size = 0;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > 4 * 1024 * 1024) {
      sendJson(res, 413, { error: { message: 'request body too large for the QA proxy', type: 'qa_proxy' } });
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => {
    void handleUpstream(req, res, Buffer.concat(chunks));
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[proxy] QA provider proxy on http://127.0.0.1:${PORT}/v1 → ${UPSTREAM} (key=${KEY.length} chars, masked)`);
});

async function shutdown(reason) {
  if (stopped) return;
  stopped = true;
  if (SUMMARY_FILE) {
    await writeFile(
      SUMMARY_FILE,
      JSON.stringify(
        {
          kind: 'qa-provider-proxy',
          note: 'QA-only loopback proxy. Product bundle contains no proxy code and no credential.',
          reason,
          startedAt,
          endedAt: Date.now(),
          totals: totals(),
          calls: calls.map((call) => ({ ...call, error: call.error ? scrub(call.error) : null })),
        },
        null,
        2,
      ),
    ).catch(() => undefined);
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
if (process.env.LIVE_PROXY_EXIT_AFTER_MS) {
  setTimeout(() => void shutdown('exit-after'), Number(process.env.LIVE_PROXY_EXIT_AFTER_MS));
}
