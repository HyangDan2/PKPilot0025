import { describe, it, expect, vi, afterEach } from 'vitest';
import { zipSync } from 'fflate';
import {
  createSession,
  createWorkspace,
  deletePath,
  deleteSession,
  deleteWorkspace,
  exportAllData,
  exportWorkspaceZip,
  getFile,
  importAllData,
  importWorkspaceZip,
  listEntries,
  listSessions,
  listWorkspaces,
  readFileText,
  renamePath,
  searchFiles,
  updateSession,
  writeFile,
  clearAllData,
} from '../../src/storage/workspaceStore';
import { resetDatabaseCache } from '../../src/storage/idb';
import { AgentError } from '../../src/agent/errors';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('workspace store (IndexedDB)', () => {
  it('creates workspaces and files, reads and lists them', async () => {
    const workspace = await createWorkspace('Test');
    await writeFile(workspace.id, 'notes/a.txt', 'hello');
    await writeFile(workspace.id, 'notes/deep/b.md', '# b');
    expect((await readFileText(workspace.id, 'notes/a.txt')).content).toBe('hello');
    const entries = await listEntries(workspace.id);
    expect(entries.map((entry) => entry.path)).toEqual(expect.arrayContaining(['notes', 'notes/a.txt', 'notes/deep', 'notes/deep/b.md']));
    const shallow = await listEntries(workspace.id, { recursive: false });
    expect(shallow.map((entry) => entry.path)).not.toContain('notes/deep/b.md');
  });

  it('refuses to overwrite without permission', async () => {
    const workspace = await createWorkspace('Test');
    await writeFile(workspace.id, 'a.txt', 'one');
    await expect(writeFile(workspace.id, 'a.txt', 'two')).rejects.toMatchObject({ kind: 'permission_denied' });
    await writeFile(workspace.id, 'a.txt', 'two', { overwrite: true });
    expect((await readFileText(workspace.id, 'a.txt')).content).toBe('two');
  });

  it('renames and deletes folders recursively', async () => {
    const workspace = await createWorkspace('Test');
    await writeFile(workspace.id, 'dir/a.txt', 'a');
    await writeFile(workspace.id, 'dir/sub/b.txt', 'b');
    await renamePath(workspace.id, 'dir', 'renamed');
    expect(await getFile(workspace.id, 'renamed/sub/b.txt')).toBeTruthy();
    const removed = await deletePath(workspace.id, 'renamed');
    expect(removed).toBeGreaterThanOrEqual(3);
    expect(await getFile(workspace.id, 'renamed/a.txt')).toBeUndefined();
  });

  it('searches text files with line numbers', async () => {
    const workspace = await createWorkspace('Test');
    await writeFile(workspace.id, 'a.txt', 'alpha\nneedle here\nomega');
    const matches = await searchFiles(workspace.id, 'needle');
    expect(matches[0]).toMatchObject({ path: 'a.txt', line: 2 });
  });

  it('survives 100 session create/update/delete cycles', async () => {
    const workspace = await createWorkspace('Stress');
    for (let index = 0; index < 100; index += 1) {
      const session = await createSession(workspace.id, `s${index}`);
      await updateSession(session.id, { messageCount: index, status: 'running' });
      if (index % 2 === 0) await deleteSession(session.id);
    }
    const sessions = await listSessions(workspace.id);
    expect(sessions).toHaveLength(50);
    expect(sessions.every((session) => session.messageCount >= 0)).toBe(true);
  });

  it('executes 100 tool-like file writes', async () => {
    const workspace = await createWorkspace('Stress');
    for (let index = 0; index < 100; index += 1) {
      await writeFile(workspace.id, `run/${index}.txt`, `value ${index}`);
    }
    const entries = await listEntries(workspace.id);
    expect(entries.filter((entry) => entry.kind === 'file')).toHaveLength(100);
  });

  it('exports and imports a workspace ZIP', async () => {
    const workspace = await createWorkspace('Zip test');
    await writeFile(workspace.id, 'docs/a.md', '# a');
    await writeFile(workspace.id, 'data/b.csv', 'x,y\n1,2');
    const exported = await exportWorkspaceZip(workspace.id);
    const imported = await importWorkspaceZip(exported.zip);
    const files = await listEntries(imported.workspace.id);
    expect(files.filter((file) => file.kind === 'file').map((file) => file.path)).toEqual(['data/b.csv', 'docs/a.md']);
    expect((await readFileText(imported.workspace.id, 'docs/a.md')).content).toBe('# a');
  });

  it('rejects unsafe ZIP paths as a whole archive', async () => {
    const manifest = { format: 'runa-workspace', version: 1, workspace: { name: 'Evil' }, files: [{ path: '../evil.txt' }] };
    const encode = (text: string) => new Uint8Array(Array.from(new TextEncoder().encode(text)));
    const zip = zipSync({ 'manifest.json': encode(JSON.stringify(manifest)), 'files/../evil.txt': encode('x') });
    await expect(importWorkspaceZip(zip)).rejects.toMatchObject({ kind: 'zip_traversal' });
  });

  it('rejects invalid and oversized archives', async () => {
    await expect(importWorkspaceZip(new TextEncoder().encode('not a zip'))).rejects.toMatchObject({ kind: 'zip_invalid' });
    const entries: Record<string, Uint8Array> = { 'manifest.json': new Uint8Array(Array.from(new TextEncoder().encode(JSON.stringify({ format: 'runa-workspace', version: 1, files: [] })))) };
    for (let index = 0; index < 501; index += 1) entries[`files/${index}.txt`] = new Uint8Array([120]);
    await expect(importWorkspaceZip(zipSync(entries))).rejects.toMatchObject({ kind: 'zip_invalid' });
  });

  it('rejects a file larger than the upload limit', async () => {
    const workspace = await createWorkspace('Big');
    const big = new ArrayBuffer(5 * 1024 * 1024 + 1);
    await expect(writeFile(workspace.id, 'big.bin', big, { mime: 'application/octet-stream' })).rejects.toMatchObject({ kind: 'file_too_large' });
  });

  it('exports and imports the full data archive', async () => {
    const workspace = await createWorkspace('All');
    await writeFile(workspace.id, 'a.txt', 'a');
    await createSession(workspace.id, 'session');
    const zip = await exportAllData();
    await clearAllData();
    expect(await listWorkspaces()).toHaveLength(0);
    const result = await importAllData(zip);
    expect(result.workspaces).toBe(1);
    const restored = await listWorkspaces();
    expect(restored[0].name).toBe('All');
    expect((await readFileText(restored[0].id, 'a.txt')).content).toBe('a');
    expect(await listSessions(restored[0].id)).toHaveLength(1);
  });

  it('deletes a workspace and its files', async () => {
    const workspace = await createWorkspace('Gone');
    await writeFile(workspace.id, 'a.txt', 'a');
    await createSession(workspace.id);
    await deleteWorkspace(workspace.id);
    expect(await listWorkspaces()).toHaveLength(0);
    expect(await listEntries(workspace.id)).toHaveLength(0);
  });

  it('reports unavailable storage instead of pretending to work', async () => {
    resetDatabaseCache();
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    await expect(listWorkspaces()).rejects.toBeInstanceOf(AgentError);
    await expect(listWorkspaces()).rejects.toMatchObject({ kind: 'storage_unavailable' });
  });
});
