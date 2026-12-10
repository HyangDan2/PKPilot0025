import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { useI18n } from '../i18n/I18nProvider';
import { Icon } from '../ui/Icons';
import { Markdown } from '../ui/Markdown';
import { formatBytes } from './format';
import { getFile, isTextMime, readFileBlob, type FileRecord } from '../storage/workspaceStore';

/**
 * Workspace file viewer (WO-BNA-HF01 · FIX-03).
 *
 * Read-only by design: it opens whatever is in IndexedDB at open time (and
 * again on demand), never writes, and never executes file content. Every
 * branch is defensive — an unknown or hostile file degrades to metadata.
 */

export type ViewerTarget = { path: string; name: string };

const PREVIEW_CHAR_LIMIT = 200_000;
const CSV_ROW_LIMIT = 500;

type Kind = 'text' | 'markdown' | 'json' | 'csv' | 'image' | 'svg' | 'pdf' | 'binary';

function extensionOf(path: string): string {
  const name = path.split('/').pop() ?? path;
  const index = name.lastIndexOf('.');
  return index === -1 ? '' : name.slice(index + 1).toLowerCase();
}

export function kindFor(path: string, mime: string): Kind {
  const ext = extensionOf(path);
  if (ext === 'svg' || mime === 'image/svg+xml') return 'svg';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'ico'].includes(ext) || mime.startsWith('image/')) return 'image';
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (['md', 'markdown', 'mdx'].includes(ext) || mime === 'text/markdown') return 'markdown';
  if (ext === 'json' || mime === 'application/json') return 'json';
  if (['csv', 'tsv'].includes(ext) || mime === 'text/csv' || mime === 'text/tab-separated-values') return 'csv';
  if (['txt', 'log', 'text', 'yml', 'yaml', 'xml', 'csv', 'tsv', 'ini', 'env', 'sh', 'js', 'ts', 'tsx', 'css', 'html'].includes(ext)) return 'text';
  if (isTextMime(mime)) return 'text';
  return 'binary';
}

/** RFC-4180 style parser: quotes, escaped quotes, CRLF, a final unterminated row. */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field.length === 0) {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim().length > 0));
}

function safeSvg(svg: string): { markup: string; changed: boolean } {
  const clean = DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'foreignObject', 'a', 'image', 'use'],
    FORBID_ATTR: ['onload', 'onclick', 'onerror', 'href', 'xlink:href', 'style'],
  });
  // Only claim something was stripped when the input really carried a
  // dangerous construct: DOMPurify also re-serializes the markup, so a length
  // comparison would flag every legitimate chart.
  const dangerous = /<script[\s>]|<foreignObject|<image[\s>]|<use[\s>]|\son\w+\s*=|javascript:|xlink:href|<a[\s>]/i.test(svg);
  return { markup: clean, changed: dangerous };
}

export function FileViewer({
  workspaceId,
  target,
  onClose,
  onDownload,
  onCopyError,
}: {
  workspaceId?: string;
  target: ViewerTarget;
  onClose: () => void;
  onDownload: (path: string) => void;
  onCopyError?: (message: string) => void;
}) {
  const { t, time } = useI18n();
  const [record, setRecord] = useState<FileRecord | null>(null);
  const [text, setText] = useState<string>('');
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [error, setError] = useState<string>('');
  const [truncated, setTruncated] = useState(false);
  const [svgNotice, setSvgNotice] = useState(false);
  const [copied, setCopied] = useState(false);
  const urlRef = useRef<string | null>(null);

  const releaseUrl = useCallback(() => {
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    setObjectUrl(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setState('loading');
    setError('');
    setText('');
    setTruncated(false);
    setSvgNotice(false);
    releaseUrl();
    void (async () => {
      if (!workspaceId) {
        setState('missing');
        return;
      }
      try {
        // Always read the latest record: the file may have been rewritten by a
        // tool while the viewer tab stayed open.
        const file = await getFile(workspaceId, target.path);
        if (cancelled) return;
        if (!file || file.kind === 'folder') {
          setState('missing');
          return;
        }
        setRecord(file);
        const kind = kindFor(file.path, file.mime);
        if (kind === 'image' || kind === 'pdf') {
          const blob = await readFileBlob(workspaceId, file.path);
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          urlRef.current = url;
          setObjectUrl(url);
        } else if (kind === 'svg') {
          const blob = await readFileBlob(workspaceId, file.path);
          if (cancelled) return;
          const raw = await blob.text();
          const { markup, changed } = safeSvg(raw);
          setSvgNotice(changed);
          const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
          urlRef.current = url;
          setObjectUrl(url);
        } else if (kind !== 'binary') {
          const blob = await readFileBlob(workspaceId, file.path);
          if (cancelled) return;
          const raw = await blob.text();
          if (raw.length > PREVIEW_CHAR_LIMIT) {
            setText(raw.slice(0, PREVIEW_CHAR_LIMIT));
            setTruncated(true);
          } else {
            setText(raw);
          }
        }
        if (!cancelled) setState('ready');
      } catch (failure) {
        if (cancelled) return;
        setError((failure as Error).message);
        setState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceId, target.path, releaseUrl]);

  useEffect(() => () => releaseUrl(), [releaseUrl]);

  const kind = record ? kindFor(record.path, record.mime) : 'binary';

  const json = useMemo(() => {
    if (kind !== 'json') return '';
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return '';
    }
  }, [kind, text]);

  const table = useMemo(() => {
    if (kind !== 'csv') return null;
    const delimiter = extensionOf(target.path) === 'tsv' ? '\t' : ',';
    const rows = parseDelimited(text, delimiter);
    if (!rows.length) return null;
    return { header: rows[0], body: rows.slice(1, CSV_ROW_LIMIT + 1), total: rows.length - 1 };
  }, [kind, text, target.path]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch (failure) {
      onCopyError?.((failure as Error).message);
    }
  };

  return (
    <article className="file-viewer" data-testid="file-viewer" aria-label={`${t('viewer.title')}: ${target.path}`}>
      <header className="file-viewer-head">
        <div className="fv-title">
          <Icon name="file" size={15} />
          <span className="fv-name" data-testid="file-viewer-name" title={target.path}>{target.name}</span>
          <code className="fv-path" data-testid="file-viewer-path">{target.path}</code>
        </div>
        <div className="fv-actions">
          {kind !== 'binary' && kind !== 'image' && kind !== 'pdf' && kind !== 'svg' && text ? (
            <button type="button" className="btn btn-sm btn-ghost" data-testid="file-viewer-copy" onClick={() => void copy()}>
              <Icon name="copy" size={12} /> {copied ? t('viewer.copied') : t('viewer.copy')}
            </button>
          ) : null}
          <button type="button" className="btn btn-sm btn-ghost" data-testid="file-viewer-download" onClick={() => onDownload(target.path)}>
            <Icon name="download" size={12} /> {t('viewer.download')}
          </button>
          <button type="button" className="icon-btn icon-btn-sm" data-testid="file-viewer-close" onClick={onClose} aria-label={t('viewer.close')} title={t('viewer.close')}>
            <Icon name="close" size={13} />
          </button>
        </div>
      </header>

      <div className="file-viewer-meta" data-testid="file-viewer-meta">
        <span>{t('viewer.path')}: <code>{target.path}</code></span>
        {record ? <span>{t('viewer.size')}: {formatBytes(record.size)}</span> : null}
        {record ? <span>{t('viewer.type')}: {record.mime || extensionOf(record.path) || '—'}</span> : null}
        {record ? <span>{t('viewer.modified')}: {time(record.updatedAt)}</span> : null}
        <span className="badge">{t('viewer.readOnly')}</span>
      </div>

      <div className="file-viewer-body" data-testid="file-viewer-body">
        {state === 'loading' ? <p className="empty-state">{t('viewer.loading')}</p> : null}
        {state === 'missing' ? (
          <p className="empty-state" data-testid="file-viewer-missing"><Icon name="alert" size={16} /> {t('viewer.notFound')}</p>
        ) : null}
        {state === 'error' ? (
          <p className="empty-state" data-testid="file-viewer-error"><Icon name="alert" size={16} /> {t('viewer.error')} · {error}</p>
        ) : null}
        {state === 'ready' && record ? (
          <>
            {record.size === 0 ? <p className="file-viewer-empty" data-testid="file-viewer-empty">{t('viewer.empty')}</p> : null}
            {kind === 'markdown' ? (
              <div className="file-viewer-markdown">
                <Markdown content={text} />
              </div>
            ) : null}
            {kind === 'json' ? (
              <pre className="file-viewer-pre" data-testid="file-viewer-json">{json || text}</pre>
            ) : null}
            {kind === 'csv' && table ? (
              <div className="file-viewer-table-wrap">
                <table className="file-viewer-table" data-testid="file-viewer-table">
                  <thead>
                    <tr>{table.header.map((cell, index) => <th key={index}>{cell}</th>)}</tr>
                  </thead>
                  <tbody>
                    {table.body.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {table.header.map((_, cellIndex) => <td key={cellIndex}>{row[cellIndex] ?? ''}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="file-viewer-note" data-testid="file-viewer-rows">
                  {t('viewer.rows', { count: table.total })} · {Math.min(table.total, CSV_ROW_LIMIT)} / {table.total}
                </p>
              </div>
            ) : null}
            {kind === 'text' ? (
              <pre className="file-viewer-pre" data-testid="file-viewer-text">{text}</pre>
            ) : null}
            {kind === 'image' && objectUrl ? (
              <figure className="file-viewer-image">
                <img src={objectUrl} alt={target.name} data-testid="file-viewer-image" />
              </figure>
            ) : null}
            {kind === 'svg' && objectUrl ? (
              <figure className="file-viewer-image">
                <img src={objectUrl} alt={target.name} data-testid="file-viewer-svg" />
                {svgNotice ? <figcaption className="file-viewer-note">{t('viewer.svgSanitized')}</figcaption> : null}
              </figure>
            ) : null}
            {kind === 'pdf' ? (
              objectUrl ? (
                <div className="file-viewer-pdf">
                  <iframe src={objectUrl} title={target.name} data-testid="file-viewer-pdf" />
                  <p className="file-viewer-note">{t('viewer.pdfUnsupported')}</p>
                </div>
              ) : (
                <p className="file-viewer-note">{t('viewer.binary')}</p>
              )
            ) : null}
            {kind === 'binary' ? (
              <div className="file-viewer-binary" data-testid="file-viewer-binary">
                <Icon name="file" size={20} />
                <p>{t('viewer.binary')}</p>
                <button type="button" className="btn btn-sm" onClick={() => onDownload(target.path)}>
                  <Icon name="download" size={12} /> {t('viewer.download')}
                </button>
              </div>
            ) : null}
            {truncated ? (
              <p className="file-viewer-note" data-testid="file-viewer-truncated">
                {t('viewer.large', { size: formatBytes(record.size) })}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </article>
  );
}
