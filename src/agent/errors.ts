/**
 * Provider / runtime error classification.
 *
 * BNA-03 requires eight distinct, user-visible error classes. The browser
 * cannot always tell CORS from DNS failure (both surface as a TypeError), so
 * that one distinction is a documented heuristic; every HTTP status class is
 * exact.
 */
export type ErrorKind =
  | 'authentication'
  | 'invalid_model'
  | 'cors'
  | 'network'
  | 'rate_limit'
  | 'unsupported_capability'
  | 'provider_timeout'
  | 'mixed_content'
  | 'server'
  | 'invalid_request'
  | 'missing_key'
  | 'aborted'
  | 'storage_quota'
  | 'storage_unavailable'
  | 'zip_invalid'
  | 'zip_traversal'
  | 'file_too_large'
  | 'path_invalid'
  | 'permission_denied'
  | 'max_iterations'
  | 'loop_abuse'
  | 'checkpoint_corrupt'
  | 'graph_failed'
  | 'tool_failed'
  | 'generic';

export type AgentErrorKind = ErrorKind;

export function toAgentError(error: unknown): AgentError {
  if (error instanceof AgentError) return error;
  const message = error instanceof Error ? error.message : String(error);
  return new AgentError('generic', message, { cause: error });
}

export class AgentError extends Error {
  readonly kind: ErrorKind;
  readonly status?: number;
  readonly detail?: string;
  readonly retryable: boolean;

  constructor(kind: ErrorKind, message: string, options: { status?: number; detail?: string; retryable?: boolean; cause?: unknown } = {}) {
    super(message);
    this.name = 'AgentError';
    this.kind = kind;
    this.status = options.status;
    this.detail = options.detail;
    this.retryable = options.retryable ?? (kind === 'rate_limit' || kind === 'provider_timeout' || kind === 'network' || kind === 'server');
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

export const ERROR_I18N_KEY: Record<ErrorKind, string> = {
  authentication: 'errors.authentication',
  invalid_model: 'errors.invalidModel',
  cors: 'errors.cors',
  network: 'errors.network',
  rate_limit: 'errors.rateLimit',
  unsupported_capability: 'errors.unsupportedCapability',
  provider_timeout: 'errors.providerTimeout',
  mixed_content: 'errors.mixedContent',
  server: 'errors.generic',
  invalid_request: 'errors.generic',
  missing_key: 'errors.missingKey',
  aborted: 'errors.aborted',
  storage_quota: 'errors.storageQuota',
  storage_unavailable: 'errors.storageUnavailable',
  zip_invalid: 'errors.zipInvalid',
  zip_traversal: 'errors.zipTraversal',
  file_too_large: 'errors.fileTooLarge',
  path_invalid: 'errors.pathInvalid',
  permission_denied: 'errors.permissionDenied',
  max_iterations: 'errors.maxIterations',
  loop_abuse: 'errors.loopAbuse',
  checkpoint_corrupt: 'errors.checkpointCorrupt',
  graph_failed: 'errors.graphFailed',
  tool_failed: 'errors.toolFailed',
  generic: 'errors.generic',
};

export function isMixedContent(baseUrl: string): boolean {
  if (typeof location === 'undefined') return false;
  try {
    const url = new URL(baseUrl);
    return location.protocol === 'https:' && url.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) throw new AgentError('invalid_request', 'Base URL is empty.');
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new AgentError('invalid_request', `Base URL is not a valid URL: ${trimmed}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AgentError('invalid_request', `Unsupported protocol: ${url.protocol}`);
  }
  let path = url.pathname.replace(/\/+$/, '');
  path = path.replace(/\/(chat\/completions|completions)$/, '');
  url.pathname = path || '/';
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

export function classifyHttpError(status: number, bodyText: string, context: 'chat' | 'models' = 'chat'): AgentError {
  const body = (bodyText || '').slice(0, 2000);
  const lower = body.toLowerCase();
  const detail = body.slice(0, 600);
  if (status === 401 || status === 403) {
    return new AgentError('authentication', `HTTP ${status}: authentication failed`, { status, detail });
  }
  if (status === 429) {
    return new AgentError('rate_limit', 'HTTP 429: rate limited', { status, detail });
  }
  if (status === 408 || status === 504) {
    return new AgentError('provider_timeout', `HTTP ${status}: provider timeout`, { status, detail });
  }
  if (status === 404) {
    if (context === 'models') {
      return new AgentError('network', 'HTTP 404: /models not found — check the base URL', { status, detail });
    }
    return new AgentError('invalid_model', 'HTTP 404: model or route not found', { status, detail });
  }
  if (status === 400 || status === 422) {
    if (/(tool|function[_ ]?call|tools)/.test(lower) && /(not support|unsupported|does not|unknown|invalid)/.test(lower)) {
      return new AgentError('unsupported_capability', 'Provider rejected tool calling', { status, detail });
    }
    if (/(model|deployment)/.test(lower) && /(not found|does not exist|invalid|unknown|unsupported)/.test(lower)) {
      return new AgentError('invalid_model', 'Provider rejected the model ID', { status, detail });
    }
    if (/(stream)/.test(lower) && /(not support|unsupported|invalid)/.test(lower)) {
      return new AgentError('unsupported_capability', 'Provider rejected streaming', { status, detail });
    }
    return new AgentError('invalid_request', `HTTP ${status}: request rejected`, { status, detail });
  }
  if (status >= 500) {
    return new AgentError('server', `HTTP ${status}: provider error`, { status, detail });
  }
  return new AgentError('generic', `HTTP ${status}: request failed`, { status, detail });
}

export function classifyFetchFailure(error: unknown): AgentError {
  if (error instanceof AgentError) return error;
  const err = error as { name?: string; message?: string };
  if (err?.name === 'AbortError') {
    return new AgentError('aborted', 'Request aborted');
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return new AgentError('network', 'Browser is offline', { detail: err?.message });
  }
  // A blocked cross-origin request and an unreachable host both surface as a
  // TypeError in browsers, with no way to read the difference.
  return new AgentError('cors', 'Request blocked or unreachable (CORS / network)', {
    detail: err?.message,
    cause: error,
  });
}
