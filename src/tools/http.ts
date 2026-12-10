import { z } from 'zod';
import { AgentError } from '../agent/errors';
import { redact } from '../agent/redact';
import type { ToolDefinition } from './types';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'] as const;

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^0\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^\[?::1\]?$/,
  /^\[?f[cd][0-9a-f]{2}:/i,
  /^\[?fe[89ab][0-9a-f]:/i,
  /\.local$/i,
  /\.internal$/i,
  /\.localhost$/i,
];

export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (!host) return true;
  if (PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(host))) return true;
  // Decimal / octal / hex IPv4 encodings resolve to addresses the browser may
  // normalise for us; reject anything that is only digits and dots.
  // A bare integer is a valid IPv4 form (e.g. 2130706433 = 127.0.0.1).
  if (/^\d+$/.test(host)) return true;
  return false;
}

export function parseTargetUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AgentError('invalid_request', `Invalid URL: ${raw}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AgentError('permission_denied', `Only http(s) URLs are allowed (got ${url.protocol})`);
  }
  if (url.username || url.password) {
    throw new AgentError('permission_denied', 'Credentials in URLs are not allowed');
  }
  if (isPrivateHost(url.hostname)) {
    throw new AgentError('permission_denied', `Private or loopback host is blocked: ${url.hostname}`);
  }
  if (typeof location !== 'undefined' && location.protocol === 'https:' && url.protocol === 'http:') {
    throw new AgentError('mixed_content', 'This HTTPS page cannot call an HTTP endpoint');
  }
  return url;
}

const inputSchema = z.object({
  method: z.enum(METHODS).describe('HTTP method.'),
  url: z.string().describe('Absolute http(s) URL. Private and loopback hosts are always blocked.'),
  headers: z.record(z.string(), z.string()).optional().describe('Request headers. Authorization headers are allowed but never logged.'),
  body: z.string().optional().describe('Request body (text).'),
  timeoutMs: z.number().int().positive().max(60_000).optional().describe('Request timeout (default 15s).'),
});

const outputSchema = z.object({
  url: z.string(),
  method: z.string(),
  status: z.number(),
  ok: z.boolean(),
  durationMs: z.number(),
  contentType: z.string(),
  body: z.string(),
  truncated: z.boolean(),
  location: z.string().optional(),
});

export const httpRequestTool: ToolDefinition<z.infer<typeof inputSchema>, z.infer<typeof outputSchema>> = {
  name: 'http_request',
  title: 'External HTTP request',
  description:
    'Call an external HTTP API. Every call that is not an allowlisted GET pauses the graph for explicit approval, and private/loopback addresses are rejected outright.',
  inputSchema,
  outputSchema,
  permission: 'external',
  approvalReason: (args, ctx) => {
    if (ctx.externalNetworkAllowed === false) {
      // No approval is offered in Mock Mode: the call is refused outright by
      // execute() below, so the agent sees a clean, real tool error.
      return null;
    }
    const url = parseTargetUrl(args.url);
    const allowlisted = ctx.allowlist.map((host) => host.trim().toLowerCase()).filter(Boolean).includes(url.hostname.toLowerCase());
    if (args.method === 'GET' && allowlisted) return null;
    return `${args.method} ${url.origin}${url.pathname}`;
  },
  async execute(args, ctx) {
    if (ctx.externalNetworkAllowed === false) {
      throw new AgentError(
        'permission_denied',
        'Mock Mode blocks external HTTP: this demo never leaves the browser. Switch to Real Mode and approve the request to send it.',
      );
    }
    const url = parseTargetUrl(args.url);
    const started = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), args.timeoutMs ?? ctx.httpTimeoutMs);
    const onAbort = () => controller.abort();
    ctx.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const headers: Record<string, string> = { Accept: 'application/json, text/plain, */*' };
      for (const [key, value] of Object.entries(args.headers ?? {})) {
        if (/^(host|content-length|connection|cookie|origin|referer)$/i.test(key)) continue;
        headers[key] = value;
      }
      const response = await fetch(url.toString(), {
        method: args.method,
        headers,
        body: args.method === 'GET' || args.method === 'HEAD' ? undefined : args.body,
        signal: controller.signal,
        // Manual redirects stop a public URL from bouncing the request to a
        // private address after the policy check.
        redirect: 'manual',
        credentials: 'omit',
      });
      const contentType = response.headers.get('content-type') ?? '';
      const location = response.headers.get('location') ?? undefined;
      const reader = response.body?.getReader();
      let body = '';
      let truncated = false;
      if (reader) {
        const decoder = new TextDecoder();
        let bytes = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > ctx.maxHttpBytes) {
            body += decoder.decode(value, { stream: true });
            truncated = true;
            await reader.cancel().catch(() => undefined);
            break;
          }
          body += decoder.decode(value, { stream: true });
        }
        body += decoder.decode();
      }
      const durationMs = Math.round(performance.now() - started);
      const safeBody = redact(body).slice(0, ctx.maxHttpBytes);
      return {
        content: `HTTP ${response.status} ${response.statusText} (${durationMs}ms)\n${safeBody}`,
        data: {
          url: url.toString(),
          method: args.method,
          status: response.status,
          ok: response.ok,
          durationMs,
          contentType,
          body: safeBody.slice(0, 20_000),
          truncated,
          ...(location ? { location } : {}),
        },
      };
    } catch (error) {
      if (error instanceof AgentError) throw error;
      if (controller.signal.aborted) {
        throw new AgentError(ctx.signal?.aborted ? 'aborted' : 'provider_timeout', 'HTTP request timed out or was cancelled');
      }
      throw new AgentError('network', `HTTP request failed: ${redact((error as Error).message)}`);
    } finally {
      clearTimeout(timer);
      ctx.signal?.removeEventListener('abort', onAbort);
    }
  },
};
