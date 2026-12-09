/**
 * Credential masking (BNA-07).
 *
 * Every secret handed to the app is registered here. Anything that leaves the
 * app as text — error messages, execution traces, exported JSON, QA reports —
 * goes through `redact()` first. The registry lives in memory only.
 */
const secrets = new Set<string>();

const PATTERNS: Array<[RegExp, string]> = [
  [/\b(sk-[A-Za-z0-9_*-]{6,})\b/g, '[REDACTED]'],
  [/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]'],
  [/\b(api[_-]?key["'\s:=]+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]'],
  [/\b(x-api-key["'\s:=]+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]'],
];

export function registerSecret(value: string | undefined | null): void {
  if (!value) return;
  const trimmed = value.trim();
  if (trimmed.length >= 4) secrets.add(trimmed);
}

export function forgetSecret(value: string | undefined | null): void {
  if (!value) return;
  secrets.delete(value.trim());
}

export function clearSecrets(): void {
  secrets.clear();
}

export function redact(input: string): string {
  let out = input;
  for (const secret of secrets) {
    if (!secret) continue;
    out = out.split(secret).join('[REDACTED]');
  }
  for (const [pattern, replacement] of PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function redactValue<T>(value: T): T {
  if (typeof value === 'string') return redact(value) as unknown as T;
  if (Array.isArray(value)) return value.map((item) => redactValue(item)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (/^(api[_-]?key|authorization|password|secret|token)$/i.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactValue(item);
      }
    }
    return out as T;
  }
  return value;
}
