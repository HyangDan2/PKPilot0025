import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { AgentError } from '../agent/errors';
import { normalizePath } from '../tools/types';
import { assertWritable, isWriteAllowed } from './writePolicy';
import {
  STORES,
  idbDelete,
  idbGet,
  idbGetAll,
  idbGetAllByIndex,
  idbPut,
  withStore,
} from './idb';

export type Workspace = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
};

export type FileRecord = {
  workspaceId: string;
  path: string;
  name: string;
  kind: 'file' | 'folder';
  mime: string;
  size: number;
  content: string | ArrayBuffer;
  createdAt: number;
  updatedAt: number;
};

export type FileEntry = Omit<FileRecord, 'content' | 'workspaceId'>;

export type SessionRecord = {
  id: string;
  workspaceId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  threadId: string;
  status: string;
  checkpointId?: string;
  messageCount: number;
  lastError?: string;
};

export { estimateStorage } from './idb';
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;
export const MAX_IMPORT_FILES = 500;

export function newId(prefix = 'id'): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj?.randomUUID) return `${prefix}_${cryptoObj.randomUUID()}`;
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function toBytes(value: string | Uint8Array | ArrayBuffer): Uint8Array {
  // `new Uint8Array` copies the bytes into the caller's realm. fflate's
  // `zipSync` checks `instanceof Uint8Array`, which fails for arrays created
  // in another realm (for example under jsdom), and would otherwise treat the
  // bytes as a directory tree.
  if (typeof value === 'string') return new Uint8Array(strToU8(value));
  if (ArrayBuffer.isView(value)) return new Uint8Array(value as unknown as ArrayLike<number>);
  return new Uint8Array(value);
}

export function isTextMime(mime: string): boolean {
  return (
    mime.startsWith('text/') ||
    /(json|javascript|xml|yaml|csv|markdown|x-sh|toml)/.test(mime)
  );
}

function byteLength(content: string | ArrayBuffer): number {
  if (typeof content === 'string') return new TextEncoder().encode(content).length;
  return content.byteLength;
}

export async function listWorkspaces(): Promise<Workspace[]> {
  const all = await idbGetAll<Workspace>(STORES.workspaces);
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getWorkspace(id: string): Promise<Workspace | undefined> {
  return idbGet<Workspace>(STORES.workspaces, id);
}

export async function createWorkspace(name: string, options: { id?: string } = {}): Promise<Workspace> {
  assertWritable('workspace.create');
  const trimmed = name.trim() || 'Untitled workspace';
  const now = Date.now();
  const workspace: Workspace = {
    id: options.id ?? newId('ws'),
    name: trimmed.slice(0, 80),
    createdAt: now,
    updatedAt: now,
  };
  await idbPut(STORES.workspaces, workspace);
  return workspace;
}

export async function renameWorkspace(id: string, name: string): Promise<void> {
  assertWritable('workspace.rename');
  const workspace = await getWorkspace(id);
  if (!workspace) throw new AgentError('generic', 'Workspace not found');
  await idbPut(STORES.workspaces, { ...workspace, name: name.trim().slice(0, 80) || workspace.name, updatedAt: Date.now() });
}

export async function touchWorkspace(id: string): Promise<void> {
  if (!isWriteAllowed()) return;
  const workspace = await getWorkspace(id);
  if (workspace) await idbPut(STORES.workspaces, { ...workspace, updatedAt: Date.now() });
}

async function allFiles(workspaceId: string): Promise<FileRecord[]> {
  return idbGetAllByIndex<FileRecord>(STORES.files, 'by_workspace', workspaceId);
}

export async function listEntries(
  workspaceId: string,
  options: { prefix?: string; recursive?: boolean } = {},
): Promise<FileEntry[]> {
  const files = await allFiles(workspaceId);
  const prefix = options.prefix ? normalizePath(options.prefix) : undefined;
  const recursive = options.recursive ?? true;
  const filtered = files.filter((file) => {
    if (file.kind === 'folder') {
      if (!prefix) return recursive ? true : !file.path.includes('/');
      return file.path.startsWith(`${prefix}/`);
    }
    if (!prefix) return recursive ? true : !file.path.includes('/');
    if (!file.path.startsWith(`${prefix}/`)) return false;
    if (recursive) return true;
    return !file.path.slice(prefix.length + 1).includes('/');
  });
  return filtered
    .map(({ content: _content, workspaceId: _workspaceId, ...entry }) => entry)
    .sort((a, b) => a.path.localeCompare(b.path));
}

export async function getFile(workspaceId: string, path: string): Promise<FileRecord | undefined> {
  return idbGet<FileRecord>(STORES.files, [workspaceId, normalizePath(path)]);
}

export async function fileExists(workspaceId: string, path: string): Promise<boolean> {
  return Boolean(await getFile(workspaceId, path));
}

export async function readFileText(workspaceId: string, path: string): Promise<{ path: string; mime: string; size: number; content: string }> {
  const file = await getFile(workspaceId, path);
  if (!file || file.kind === 'folder') throw new AgentError('generic', `File not found: ${path}`);
  if (typeof file.content !== 'string') {
    if (!isTextMime(file.mime)) throw new AgentError('generic', `Binary file cannot be read as text: ${path}`);
    try {
      return { path: file.path, mime: file.mime, size: file.size, content: new TextDecoder().decode(file.content) };
    } catch {
      throw new AgentError('generic', `File is not valid UTF-8: ${path}`);
    }
  }
  return { path: file.path, mime: file.mime, size: file.size, content: file.content };
}

export async function readFileBlob(workspaceId: string, path: string): Promise<Blob> {
  const file = await getFile(workspaceId, path);
  if (!file || file.kind === 'folder') throw new AgentError('generic', `File not found: ${path}`);
  if (typeof file.content === 'string') return new Blob([file.content], { type: file.mime || 'text/plain' });
  return new Blob([file.content], { type: file.mime || 'application/octet-stream' });
}

export async function writeFile(
  workspaceId: string,
  path: string,
  content: string | ArrayBuffer | Blob,
  options: { mime?: string; overwrite?: boolean; kind?: 'file' | 'folder' } = {},
): Promise<{ path: string; size: number; created: boolean }> {
  assertWritable('file.write');
  const clean = normalizePath(path);
  const existing = await getFile(workspaceId, clean);
  if (existing && !options.overwrite) {
    throw new AgentError('permission_denied', `File already exists: ${clean}`, { detail: 'overwrite-required' });
  }
  let stored: string | ArrayBuffer;
  let size: number;
  if (typeof content === 'string') {
    stored = content;
    size = byteLength(content);
  } else if (content instanceof Blob) {
    const buffer = await content.arrayBuffer();
    stored = buffer;
    size = buffer.byteLength;
  } else {
    stored = content;
    size = content.byteLength;
  }
  if (size > MAX_UPLOAD_BYTES) {
    throw new AgentError('file_too_large', `File is larger than ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB`);
  }
  const now = Date.now();
  const record: FileRecord = {
    workspaceId,
    path: clean,
    name: clean.split('/').pop() ?? clean,
    kind: options.kind ?? 'file',
    mime: options.mime ?? (clean.endsWith('.json') ? 'application/json' : 'text/plain'),
    size,
    content: options.kind === 'folder' ? '' : stored,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await idbPut(STORES.files, record);
  // Materialise parent folders so empty directories survive export.
  const parts = clean.split('/');
  parts.pop();
  for (let i = 1; i <= parts.length; i += 1) {
    const folderPath = parts.slice(0, i).join('/');
    if (!(await fileExists(workspaceId, folderPath))) {
      await idbPut<FileRecord>(STORES.files, {
        workspaceId,
        path: folderPath,
        name: folderPath.split('/').pop() ?? folderPath,
        kind: 'folder',
        mime: 'inode/directory',
        size: 0,
        content: '',
        createdAt: now,
        updatedAt: now,
      });
    }
  }
  await touchWorkspace(workspaceId);
  return { path: clean, size, created: !existing };
}

export async function createFolder(workspaceId: string, path: string): Promise<void> {
  assertWritable('folder.create');
  const clean = normalizePath(path);
  if (await fileExists(workspaceId, clean)) throw new AgentError('generic', 'A file or folder already exists at that path');
  await writeFile(workspaceId, clean, '', { kind: 'folder', mime: 'inode/directory' });
}

export async function deletePath(workspaceId: string, path: string): Promise<number> {
  assertWritable('path.delete');
  const clean = normalizePath(path);
  const files = await allFiles(workspaceId);
  const targets = files.filter((file) => file.path === clean || file.path.startsWith(`${clean}/`));
  for (const file of targets) {
    await idbDelete(STORES.files, [workspaceId, file.path]);
  }
  await touchWorkspace(workspaceId);
  return targets.length;
}

export async function renamePath(workspaceId: string, from: string, to: string): Promise<void> {
  assertWritable('path.rename');
  const source = normalizePath(from);
  const target = normalizePath(to);
  if (await fileExists(workspaceId, target)) throw new AgentError('generic', `Target already exists: ${target}`);
  const files = await allFiles(workspaceId);
  const targets = files.filter((file) => file.path === source || file.path.startsWith(`${source}/`));
  if (targets.length === 0) throw new AgentError('generic', `Not found: ${source}`);
  for (const file of targets) {
    const nextPath = target + file.path.slice(source.length);
    await idbDelete(STORES.files, [workspaceId, file.path]);
    await idbPut(STORES.files, {
      ...file,
      path: nextPath,
      name: nextPath.split('/').pop() ?? nextPath,
      updatedAt: Date.now(),
    });
  }
  await touchWorkspace(workspaceId);
}

export async function searchFiles(
  workspaceId: string,
  query: string,
  options: { maxResults?: number } = {},
): Promise<Array<{ path: string; line?: number; snippet: string }>> {
  const needle = query.toLowerCase();
  if (!needle) return [];
  const maxResults = options.maxResults ?? 20;
  const files = (await allFiles(workspaceId)).filter((file) => file.kind === 'file' && isTextMime(file.mime));
  const matches: Array<{ path: string; line?: number; snippet: string }> = [];
  for (const file of files) {
    if (matches.length >= maxResults) break;
    let text = '';
    if (typeof file.content === 'string') text = file.content;
    else if (file.size < 2_000_000) text = new TextDecoder().decode(file.content);
    if (!text) continue;
    const lines = text.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      if (lines[index].toLowerCase().includes(needle)) {
        matches.push({ path: file.path, line: index + 1, snippet: lines[index].trim().slice(0, 240) });
        if (matches.length >= maxResults) break;
      }
    }
  }
  return matches;
}

export async function deleteWorkspace(workspaceId: string): Promise<void> {
  assertWritable('workspace.delete');
  const sessions = await idbGetAllByIndex<SessionRecord>(STORES.sessions, 'by_workspace', workspaceId);
  for (const session of sessions) {
    await idbDelete(STORES.sessions, session.id);
  }
  await withStore(STORES.files, 'readwrite', async (store) => {
    const files = await new Promise<FileRecord[]>((resolve, reject) => {
      const request = store.index('by_workspace').getAll(workspaceId);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    for (const file of files) store.delete([workspaceId, file.path]);
  });
  await idbDelete(STORES.workspaces, workspaceId);
}

/* Sessions ---------------------------------------------------------------- */

export async function listSessions(workspaceId: string): Promise<SessionRecord[]> {
  const sessions = await idbGetAllByIndex<SessionRecord>(STORES.sessions, 'by_workspace', workspaceId);
  return sessions.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getSession(id: string): Promise<SessionRecord | undefined> {
  return idbGet<SessionRecord>(STORES.sessions, id);
}

export async function createSession(
  workspaceId: string,
  title = 'New session',
  options: { id?: string; threadId?: string } = {},
): Promise<SessionRecord> {
  assertWritable('session.create');
  const now = Date.now();
  const session: SessionRecord = {
    id: options.id ?? newId('s'),
    workspaceId,
    title,
    createdAt: now,
    updatedAt: now,
    threadId: options.threadId ?? newId('thread'),
    status: 'idle',
    messageCount: 0,
  };
  await idbPut(STORES.sessions, session);
  return session;
}

export async function updateSession(id: string, patch: Partial<SessionRecord>): Promise<SessionRecord> {
  assertWritable('session.update');
  const session = await getSession(id);
  if (!session) throw new AgentError('generic', 'Session not found');
  const next: SessionRecord = { ...session, ...patch, updatedAt: Date.now() };
  await idbPut(STORES.sessions, next);
  return next;
}

export async function deleteSession(id: string): Promise<void> {
  assertWritable('session.delete');
  const session = await getSession(id);
  if (!session) return;
  await idbDelete(STORES.sessions, id);
}

/* ZIP -------------------------------------------------------------------- */

export type WorkspaceExport = { name: string; files: number; bytes: number; zip: Uint8Array };

export async function exportWorkspaceZip(workspaceId: string): Promise<WorkspaceExport> {
  const workspace = await getWorkspace(workspaceId);
  if (!workspace) throw new AgentError('generic', 'Workspace not found');
  const files = await allFiles(workspaceId);
  const entries: Record<string, Uint8Array> = {};
  const manifestFiles: Array<{ path: string; mime: string; size: number }> = [];
  for (const file of files) {
    if (file.kind === 'folder') continue;
    entries[`files/${file.path}`] = toBytes(file.content);
    manifestFiles.push({ path: file.path, mime: file.mime, size: file.size });
  }
  const manifest = {
    format: 'runa-workspace',
    version: 1,
    exportedAt: new Date().toISOString(),
    workspace: { name: workspace.name },
    files: manifestFiles,
  };
  entries['manifest.json'] = toBytes(JSON.stringify(manifest, null, 2));
  const zip = zipSync(entries, { level: 6 });
  return {
    name: workspace.name,
    files: manifestFiles.length,
    bytes: zip.byteLength,
    zip,
  };
}

export async function importWorkspaceZip(data: Uint8Array): Promise<{ workspace: Workspace; fileCount: number }> {
  assertWritable('workspace.import');
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(data);
  } catch {
    throw new AgentError('zip_invalid', 'The file is not a readable ZIP archive');
  }
  const names = Object.keys(entries);
  if (names.length > MAX_IMPORT_FILES) {
    throw new AgentError('zip_invalid', `Archive contains more than ${MAX_IMPORT_FILES} entries`);
  }
  let total = 0;
  for (const name of names) {
    total += entries[name].byteLength;
    if (total > MAX_IMPORT_BYTES) throw new AgentError('file_too_large', 'Archive expands beyond the import limit');
  }
  const manifestBytes = entries['manifest.json'];
  if (!manifestBytes) throw new AgentError('zip_invalid', 'manifest.json is missing');
  let manifest: { format?: string; workspace?: { name?: string }; files?: Array<{ path: string; mime?: string }> };
  try {
    manifest = JSON.parse(strFromU8(manifestBytes));
  } catch {
    throw new AgentError('zip_invalid', 'manifest.json is not valid JSON');
  }
  if (manifest.format !== 'runa-workspace') throw new AgentError('zip_invalid', 'Not a Rúna workspace archive');
  const workspace = await createWorkspace(manifest.workspace?.name ? `${manifest.workspace.name}` : 'Imported workspace');
  let fileCount = 0;
  for (const [name, bytes] of Object.entries(entries)) {
    if (!name.startsWith('files/')) continue;
    const rawPath = name.slice('files/'.length);
    if (!rawPath || rawPath.endsWith('/')) continue;
    let path: string;
    try {
      path = normalizePath(rawPath);
    } catch {
      // Path traversal or absolute path: reject the whole archive rather than
      // silently writing a partial workspace.
      await deleteWorkspace(workspace.id);
      throw new AgentError('zip_traversal', `Unsafe path in archive: ${rawPath}`);
    }
    const meta = manifest.files?.find((file) => file.path === path);
    const mime = meta?.mime ?? (path.endsWith('.json') ? 'application/json' : path.endsWith('.md') ? 'text/markdown' : path.endsWith('.csv') ? 'text/csv' : 'text/plain');
    const isText = isTextMime(mime);
    await writeFile(workspace.id, path, isText ? strFromU8(bytes) : new Uint8Array(bytes).buffer as ArrayBuffer, {
      mime,
      overwrite: true,
    });
    fileCount += 1;
  }
  return { workspace, fileCount };
}

/* Full data archive ------------------------------------------------------ */

export async function exportAllData(): Promise<Uint8Array> {
  const workspaces = await idbGetAll<Workspace>(STORES.workspaces);
  const files = await idbGetAll<FileRecord>(STORES.files);
  const sessions = await idbGetAll<SessionRecord>(STORES.sessions);
  const checkpoints = await idbGetAll<Record<string, unknown>>(STORES.checkpoints);
  const writes = await idbGetAll<Record<string, unknown>>(STORES.writes);
  const entries: Record<string, Uint8Array> = {};
  const encode = (value: unknown) => {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    return strToU8(JSON.stringify(value));
  };
  for (const file of files) {
    if (file.kind === 'folder') continue;
    entries[`files/${file.workspaceId}/${file.path}`] = toBytes(file.content);
  }
  for (const row of checkpoints as Array<{ threadId: string; ns: string; checkpointId: string; checkpoint: unknown }>) {
    entries[`checkpoints/${row.threadId}/${row.ns || '_'}/${row.checkpointId}.bin`] = encode(row.checkpoint);
  }
  for (const row of writes as Array<{ threadId: string; ns: string; checkpointId: string; writeKey: string; value: unknown }>) {
    entries[`writes/${row.threadId}/${row.ns || '_'}/${row.checkpointId}/${encodeURIComponent(row.writeKey)}.bin`] = encode(row.value);
  }
  const manifest = {
    format: 'runa-data',
    version: 1,
    exportedAt: new Date().toISOString(),
    workspaces,
    sessions,
    files: files.map(({ content: _content, ...rest }) => rest),
    checkpoints,
    writes,
  };
  entries['data-manifest.json'] = toBytes(JSON.stringify(manifest, null, 2));
  return zipSync(entries, { level: 6 });
}

export async function importAllData(data: Uint8Array): Promise<{ workspaces: number; sessions: number }> {
  assertWritable('data.import');
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(data);
  } catch {
    throw new AgentError('zip_invalid', 'The archive is not readable');
  }
  const manifestBytes = entries['data-manifest.json'];
  if (!manifestBytes) throw new AgentError('zip_invalid', 'data-manifest.json is missing');
  const manifest = JSON.parse(strFromU8(manifestBytes)) as {
    format?: string;
    workspaces?: Workspace[];
    sessions?: SessionRecord[];
    files?: Array<Omit<FileRecord, 'content'>>;
    checkpoints?: Array<Record<string, unknown>>;
    writes?: Array<Record<string, unknown>>;
  };
  if (manifest.format !== 'runa-data') throw new AgentError('zip_invalid', 'Not a Rúna data archive');
  for (const workspace of manifest.workspaces ?? []) await idbPut(STORES.workspaces, workspace);
  for (const file of manifest.files ?? []) {
    const key = `files/${file.workspaceId}/${file.path}`;
    const bytes = entries[key];
    if (!bytes) continue;
    const content = isTextMime(file.mime) ? strFromU8(bytes) : (new Uint8Array(bytes).buffer as ArrayBuffer);
    await idbPut(STORES.files, { ...file, content } satisfies FileRecord);
  }
  for (const session of manifest.sessions ?? []) await idbPut(STORES.sessions, session);
  for (const row of manifest.checkpoints ?? []) {
    const item = row as { threadId: string; ns: string; checkpointId: string; checkpoint: unknown };
    const key = `checkpoints/${item.threadId}/${item.ns || '_'}/${item.checkpointId}.bin`;
    const bytes = entries[key];
    if (bytes) await idbPut(STORES.checkpoints, { ...item, checkpoint: bytes });
    else await idbPut(STORES.checkpoints, item);
  }
  for (const row of manifest.writes ?? []) {
    const item = row as { threadId: string; ns: string; checkpointId: string; writeKey: string; value: unknown };
    const key = `writes/${item.threadId}/${item.ns || '_'}/${item.checkpointId}/${encodeURIComponent(item.writeKey)}.bin`;
    const bytes = entries[key];
    if (bytes) await idbPut(STORES.writes, { ...item, value: bytes });
    else await idbPut(STORES.writes, item);
  }
  return { workspaces: manifest.workspaces?.length ?? 0, sessions: manifest.sessions?.length ?? 0 };
}

export async function clearAllData(): Promise<void> {
  assertWritable('data.clear');
  await withStore(STORES.files, 'readwrite', (store) => store.clear());
  await withStore(STORES.sessions, 'readwrite', (store) => store.clear());
  await withStore(STORES.checkpoints, 'readwrite', (store) => store.clear());
  await withStore(STORES.writes, 'readwrite', (store) => store.clear());
  await withStore(STORES.workspaces, 'readwrite', (store) => store.clear());
  await withStore(STORES.meta, 'readwrite', (store) => store.clear());
}
