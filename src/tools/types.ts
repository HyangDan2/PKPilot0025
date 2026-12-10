import type { z } from 'zod';

export type FileKind = 'file' | 'folder';

export type ToolFileEntry = {
  path: string;
  name: string;
  kind: FileKind;
  mime: string;
  size: number;
  updatedAt: number;
};

/**
 * The slice of the workspace that tools may touch. Keeping it narrow makes
 * every tool unit-testable without IndexedDB and keeps tool permissions in
 * one place.
 */
export interface ToolWorkspace {
  listFiles(options?: { prefix?: string; recursive?: boolean }): Promise<ToolFileEntry[]>;
  readFile(path: string): Promise<{ path: string; mime: string; size: number; content: string }>;
  fileExists(path: string): Promise<boolean>;
  writeFile(
    path: string,
    content: string,
    options?: { mime?: string; overwrite?: boolean },
  ): Promise<{ path: string; size: number; created: boolean }>;
  searchFiles(query: string, options?: { maxResults?: number }): Promise<Array<{ path: string; line?: number; snippet: string }>>;
}

export type ToolContext = {
  workspace: ToolWorkspace;
  sessionId: string;
  workspaceId: string;
  allowlist: string[];
  signal?: AbortSignal;
  httpTimeoutMs: number;
  maxHttpBytes: number;
  maxReadBytes: number;
  /**
   * Mock Mode sets this to false. The tool registry stays identical in both
   * modes (execution parity), but no tool may leave the browser while the
   * demo is running.
   */
  externalNetworkAllowed?: boolean;
};

export type ToolOutput<T = unknown> = {
  content: string;
  data: T;
  artifact?: unknown;
};

export type ToolDefinition<TInput = any, TData = any> = {
  name: string;
  description: string;
  /** Human-readable title used in the inspector and approval dialog. */
  title: string;
  inputSchema: z.ZodType<TInput>;
  outputSchema: z.ZodType<TData>;
  /** read: no side effects; write: changes workspace; external: leaves the browser. */
  permission: 'read' | 'write' | 'external';
  /**
   * Returns a reason string when this exact call needs explicit user approval.
   * The decision is computed from the tool call itself, never from model text.
   */
  approvalReason?: (args: TInput, ctx: ToolContext) => Promise<string | null> | string | null;
  execute: (args: TInput, ctx: ToolContext) => Promise<ToolOutput<TData>>;
};

export type ToolRunResult = {
  name: string;
  toolCallId: string;
  ok: boolean;
  output?: string;
  data?: unknown;
  artifact?: unknown;
  errorKind?: string;
  error?: string;
  durationMs: number;
  denied?: boolean;
  approvalReason?: string;
};

export const MAX_TOOL_RESULT_CHARS = 24_000;

export function truncate(text: string, limit = MAX_TOOL_RESULT_CHARS): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n…[truncated ${text.length - limit} characters]`;
}

export function normalizePath(input: string): string {
  const raw = (input ?? '').trim();
  if (!raw) throw new Error('Path is empty.');
  if (raw.includes('\\')) throw new Error('Backslashes are not allowed in paths.');
  if (raw.startsWith('/')) throw new Error('Absolute paths are not allowed.');
  if (raw.length > 256) throw new Error('Path is longer than 256 characters.');
  const parts = raw.split('/');
  const clean: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') throw new Error('Parent traversal is not allowed.');
    if (/[\u0000-\u001f<>:"|?*]/.test(part)) throw new Error(`Path segment contains invalid characters: ${part}`);
    if (part.length > 128) throw new Error('A path segment is longer than 128 characters.');
    clean.push(part);
  }
  if (clean.length === 0) throw new Error('Path is empty.');
  return clean.join('/');
}
