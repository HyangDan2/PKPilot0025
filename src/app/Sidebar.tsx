import { useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import { Icon } from '../ui/Icons';
import { formatBytes, timeAgo } from './format';
import type { SessionRecord, Workspace, FileEntry } from '../storage/workspaceStore';

type TreeNode = { name: string; path: string; kind: 'file' | 'folder'; children: TreeNode[]; size: number };

function buildTree(entries: FileEntry[]): TreeNode[] {
  const root: TreeNode = { name: '', path: '', kind: 'folder', children: [], size: 0 };
  const folders = new Map<string, TreeNode>([['', root]]);
  const ensureFolder = (path: string): TreeNode => {
    if (folders.has(path)) return folders.get(path)!;
    const parts = path.split('/');
    const name = parts.pop()!;
    const parent = ensureFolder(parts.join('/'));
    const node: TreeNode = { name, path, kind: 'folder', children: [], size: 0 };
    parent.children.push(node);
    folders.set(path, node);
    return node;
  };
  for (const entry of entries) {
    const parentPath = entry.path.split('/').slice(0, -1).join('/');
    const parent = ensureFolder(parentPath);
    if (entry.kind === 'folder') {
      ensureFolder(entry.path);
    } else {
      parent.children.push({ name: entry.name, path: entry.path, kind: 'file', children: [], size: entry.size });
    }
  }
  const sort = (node: TreeNode) => {
    node.children.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'folder' ? -1 : 1));
    node.children.forEach(sort);
  };
  sort(root);
  return root.children;
}

function FileTree({
  nodes,
  depth = 0,
  onDownload,
  onDelete,
  onOpen,
  readOnly,
}: {
  nodes: TreeNode[];
  depth?: number;
  onDownload: (path: string) => void;
  onDelete: (path: string) => void;
  onOpen: (path: string) => void;
  readOnly: boolean;
}) {
  const { n } = useI18n();
  return (
    <ul className="file-tree" role={depth === 0 ? 'tree' : 'group'}>
      {nodes.map((node) =>
        node.kind === 'folder' ? (
          <li key={node.path} role="treeitem" aria-expanded="true">
            <details open>
              <summary className="file-row folder-row" style={{ paddingLeft: `${8 + depth * 12}px` }}>
                <Icon name="folder" size={14} />
                <span className="file-name" title={node.path}>{node.name}</span>
              </summary>
              <FileTree nodes={node.children} depth={depth + 1} onDownload={onDownload} onDelete={onDelete} onOpen={onOpen} readOnly={readOnly} />
            </details>
          </li>
        ) : (
          <li key={node.path} role="treeitem">
            <div className="file-row" data-testid="file-row" style={{ paddingLeft: `${8 + depth * 12}px` }}>
              <Icon name={/\.(png|jpe?g|svg|webp)$/i.test(node.path) ? 'chart' : 'file'} size={14} />
              <button
                type="button"
                className="file-name file-open"
                data-testid="file-open"
                title={`${node.path} · ${formatBytes(node.size)}`}
                onClick={() => onOpen(node.path)}
              >
                {node.name}
              </button>
              <span className="file-actions">
                <button type="button" className="icon-btn icon-btn-sm" onClick={() => onDownload(node.path)} aria-label={`${node.name} — download`} title="Download">
                  <Icon name="download" size={13} />
                </button>
                {!readOnly ? (
                  <button type="button" className="icon-btn icon-btn-sm" onClick={() => onDelete(node.path)} aria-label={`${node.name} — delete`} title="Delete">
                    <Icon name="trash" size={13} />
                  </button>
                ) : null}
              </span>
            </div>
          </li>
        ),
      )}
      {nodes.length === 0 ? <li className="file-empty">{n(0)}</li> : null}
    </ul>
  );
}

export function Sidebar({
  workspaces,
  workspace,
  sessions,
  activeSession,
  files,
  storage,
  onSelectWorkspace,
  onNewWorkspace,
  onRenameWorkspace,
  onDeleteWorkspace,
  onExportWorkspace,
  onImportWorkspace,
  onNewSession,
  onSelectSession,
  onDeleteSession,
  onUploadFiles,
  onDownloadFile,
  onDeleteFile,
  onOpenFile,
  onOpenSamples,
  readOnly,
}: {
  workspaces: Workspace[];
  workspace?: Workspace;
  sessions: SessionRecord[];
  activeSession?: SessionRecord;
  files: FileEntry[];
  storage: { usage: number; quota: number; percent: number } | null;
  onSelectWorkspace: (id: string) => void;
  onNewWorkspace: () => void;
  onRenameWorkspace: () => void;
  onDeleteWorkspace: () => void;
  onExportWorkspace: () => void;
  onImportWorkspace: (file: File) => void;
  onNewSession: () => void;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onUploadFiles: (files: File[]) => void;
  onDownloadFile: (path: string) => void;
  onDeleteFile: (path: string) => void;
  onOpenFile: (path: string) => void;
  onOpenSamples: () => void;
  readOnly: boolean;
}) {
  const { t } = useI18n();
  const [sessionQuery, setSessionQuery] = useState('');
  const [fileQuery, setFileQuery] = useState('');
  const uploadRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const visibleSessions = useMemo(
    () => sessions.filter((session) => session.title.toLowerCase().includes(sessionQuery.toLowerCase())),
    [sessions, sessionQuery],
  );
  const visibleFiles = useMemo(
    () =>
      files.filter((file) => file.kind === 'file' && file.path.toLowerCase().includes(fileQuery.toLowerCase())),
    [files, fileQuery],
  );
  const tree = useMemo(() => buildTree(visibleFiles), [visibleFiles]);
  const warning = storage && storage.quota > 0 && storage.percent >= 80;

  return (
    <aside
      className={`sidebar ${dragging ? 'is-dragging' : ''}`}
      aria-label={t('header.sidebar')}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) {
          event.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const dropped = Array.from(event.dataTransfer.files ?? []);
        if (dropped.length) onUploadFiles(dropped);
      }}
    >
      <div className="panel-section workspaces-section">
        <div className="panel-heading">
          <h2>{t('sidebar.workspaceExplorer')}</h2>
          <div className="panel-heading-actions">
            <button type="button" className="icon-btn icon-btn-sm" onClick={onNewWorkspace} aria-label={t('sidebar.newWorkspace')} title={readOnly ? t('lock.readOnlyReason') : t('sidebar.newWorkspace')} disabled={readOnly}>
              <Icon name="plus" size={14} />
            </button>
            <button type="button" className="icon-btn icon-btn-sm" onClick={() => importRef.current?.click()} aria-label={t('sidebar.importWorkspace')} title={readOnly ? t('lock.readOnlyReason') : t('sidebar.importWorkspace')} disabled={readOnly}>
              <Icon name="upload" size={14} />
            </button>
            <button type="button" className="icon-btn icon-btn-sm" onClick={onExportWorkspace} aria-label={t('sidebar.exportWorkspace')} title={t('sidebar.exportWorkspace')}>
              <Icon name="download" size={14} />
            </button>
          </div>
        </div>
        <ul className="workspace-list">
          {workspaces.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                data-testid="workspace-item" className={`workspace-item ${item.id === workspace?.id ? 'is-active' : ''}`}
                onClick={() => onSelectWorkspace(item.id)}
                aria-current={item.id === workspace?.id}
              >
                <Icon name="layers" size={14} />
                <span className="workspace-name" title={item.name}>{item.name}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="workspace-actions">
          <button type="button" className="text-btn" onClick={onRenameWorkspace} disabled={readOnly} title={readOnly ? t('lock.readOnlyReason') : undefined}>
            <Icon name="edit" size={13} /> {t('common.rename')}
          </button>
          <button type="button" className="text-btn danger" onClick={onDeleteWorkspace} disabled={readOnly} title={readOnly ? t('lock.readOnlyReason') : undefined}>
            <Icon name="trash" size={13} /> {t('common.delete')}
          </button>
        </div>
        <input
          ref={importRef}
          type="file"
          accept=".zip,application/zip"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onImportWorkspace(file);
            event.target.value = '';
          }}
        />
      </div>

      <div className="panel-section sessions-section">
        <div className="panel-heading">
          <h2>{t('sidebar.sessionExplorer')}</h2>
          <button type="button" data-testid="new-session" className="icon-btn icon-btn-sm" onClick={onNewSession} aria-label={t('sidebar.newSession')} title={readOnly ? t('lock.readOnlyReason') : t('sidebar.newSession')} disabled={readOnly}>
            <Icon name="plus" size={14} />
          </button>
        </div>
        <label className="search-field">
          <Icon name="search" size={13} />
          <input value={sessionQuery} onChange={(event) => setSessionQuery(event.target.value)} placeholder={t('sidebar.searchSessions')} aria-label={t('sidebar.searchSessions')} />
        </label>
        <ul className="session-list">
          {visibleSessions.map((session) => (
            <li key={session.id}>
              <div data-testid="session-item" className={`session-item ${session.id === activeSession?.id ? 'is-active' : ''}`}>
                <button
                  type="button"
                  className="session-select"
                  onClick={() => onSelectSession(session.id)}
                  aria-current={session.id === activeSession?.id}
                >
                  <span className={`dot ${session.status === 'running' ? 'dot-live' : session.status === 'awaiting_approval' ? 'dot-warn' : session.status === 'failed' ? 'dot-danger' : ''}`} />
                  <span className="session-text">
                    <span className="session-title" title={session.title}>{session.title}</span>
                    <span className="session-meta">
                      {timeAgo(session.updatedAt, t)} · {session.messageCount} {t('inspector.messageCount').toLowerCase()}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn-sm session-delete"
                  aria-label={`${session.title} — ${t('common.delete')}`}
                  title={readOnly ? t('lock.readOnlyReason') : t('common.delete')}
                  disabled={readOnly}
                  onClick={() => onDeleteSession(session.id)}
                >
                  <Icon name="trash" size={12} />
                </button>
              </div>
            </li>
          ))}
          {visibleSessions.length === 0 ? <li className="empty-state compact">{t('sidebar.emptySessions')}</li> : null}
        </ul>
      </div>

      <div className="panel-section files-section">
        <div className="panel-heading">
          <h2>{t('sidebar.fileExplorer')}</h2>
          <button type="button" className="icon-btn icon-btn-sm" onClick={() => uploadRef.current?.click()} aria-label={t('sidebar.uploadFile')} title={t('sidebar.uploadFile')} disabled={readOnly}>
            <Icon name="upload" size={14} />
          </button>
        </div>
        <label className="search-field">
          <Icon name="search" size={13} />
          <input value={fileQuery} onChange={(event) => setFileQuery(event.target.value)} placeholder={t('sidebar.searchFiles')} aria-label={t('sidebar.searchFiles')} />
        </label>
        <div className="file-list-wrap">
          {tree.length ? (
            <FileTree nodes={tree} onDownload={onDownloadFile} onDelete={onDeleteFile} onOpen={onOpenFile} readOnly={readOnly} />
          ) : (
            <p className="empty-state compact">{t('sidebar.emptyFiles')}</p>
          )}
        </div>
        <p className="drop-hint">{t('sidebar.dropFiles')}</p>
        <input
          ref={uploadRef}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            const selected = Array.from(event.target.files ?? []);
            if (selected.length) onUploadFiles(selected);
            event.target.value = '';
          }}
        />
      </div>

      <div className="sidebar-footer">
        <button type="button" data-testid="open-samples" className="btn btn-ghost samples-button" onClick={onOpenSamples}>
          <Icon name="sparkle" size={14} /> {t('sidebar.samples')}
        </button>
        {storage ? (
          <div className={`storage-meter ${warning ? 'is-warning' : ''}`} title={t('sidebar.storageNotice')}>
            <span className="storage-track">
              <span className="storage-fill" style={{ width: `${Math.min(100, Math.max(1, storage.percent))}%` }} />
            </span>
            <span className="storage-text">
              {formatBytes(storage.usage)} / {formatBytes(storage.quota)}
            </span>
          </div>
        ) : null}
        <p className="storage-note">{warning && storage ? t('sidebar.storagePressure', { percent: storage.percent }) : t('sidebar.storageNotice')}</p>
      </div>
    </aside>
  );
}
