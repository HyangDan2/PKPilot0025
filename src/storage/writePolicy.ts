import { AgentError } from '../agent/errors';

/**
 * Workspace write policy (WO-BNA-HF01 · FIX-07).
 *
 * Ownership of a workspace is decided by the Web Lock, but the lock alone is
 * only an advisory signal: a second tab could still reach IndexedDB and modify
 * the same records. Every mutation in `workspaceStore` therefore passes
 * through this gate, so the UI handlers and the storage layer enforce the same
 * rule. Reads (conversation history, file preview, download, inspector, trace
 * export, settings, workspace switching) never consult it.
 *
 * The default is closed: a tab is read-only until its lock attempt has
 * succeeded (or until the browser is known not to support Web Locks). Tests
 * and non-UI callers open the gate explicitly.
 */
let writeAllowed = false;
let blockedReason = 'The workspace is not owned by this tab yet.';

export function setWriteAllowed(allow: boolean, reason?: string): void {
  writeAllowed = allow;
  if (reason) blockedReason = reason;
}

export function isWriteAllowed(): boolean {
  return writeAllowed;
}

/** Raised for every blocked mutation, so callers can show one consistent message. */
export function assertWritable(operation: string): void {
  if (writeAllowed) return;
  throw new AgentError('permission_denied', `The workspace is read-only in this tab: ${operation} was not applied.`, {
    detail: `read_only:${operation}; ${blockedReason}`,
  });
}
