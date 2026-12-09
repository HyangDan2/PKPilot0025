import { useMemo, useState } from 'react';
import { HD2LabMark } from '../brand/Logo';
import { Icon } from '../ui/Icons';
import { renderMarkdown } from '../ui/Markdown';
import '../styles/docs.css';

const BASE = import.meta.env.BASE_URL;

const DOCS: Array<{ id: string; title: string; file: string; group: string }> = [
  { id: '01', title: 'Product Overview', file: '01-product-overview.md', group: 'Product' },
  { id: '02', title: 'Architecture Specification', file: '02-architecture.md', group: 'Product' },
  { id: '03', title: 'Design System Specification', file: '03-design-system.md', group: 'Product' },
  { id: '04', title: 'Agent Runtime Specification', file: '04-agent-runtime.md', group: 'Engineering' },
  { id: '05', title: 'Tool Development Guide', file: '05-tool-guide.md', group: 'Engineering' },
  { id: '06', title: 'Provider Integration Guide', file: '06-provider-integration.md', group: 'Engineering' },
  { id: '07', title: 'Workspace & Persistence Specification', file: '07-workspace-persistence.md', group: 'Engineering' },
  { id: '08', title: 'Security Specification', file: '08-security.md', group: 'Engineering' },
  { id: '09', title: 'User Manual', file: '09-user-manual.md', group: 'Manuals' },
  { id: '10', title: 'Developer Manual', file: '10-developer-manual.md', group: 'Manuals' },
  { id: '11', title: 'Deployment Manual', file: '11-deployment.md', group: 'Manuals' },
  { id: '12', title: 'Performance Report', file: '12-performance-report.md', group: 'Evidence' },
  { id: '13', title: 'Intelligence Benchmark Report', file: '13-benchmark-report.md', group: 'Evidence' },
  { id: '14', title: 'QA Report', file: '14-qa-report.md', group: 'Evidence' },
  { id: '15', title: 'Engineering Closure Report', file: '15-closure-report.md', group: 'Evidence' },
];

const rawFiles = import.meta.glob('../../docs/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

function rawFor(file: string): string | undefined {
  const entry = Object.entries(rawFiles).find(([path]) => path.endsWith(`/${file}`));
  return entry?.[1];
}

export function Docs() {
  const [active, setActive] = useState(DOCS[0].file);
  const [query, setQuery] = useState('');
  const doc = DOCS.find((item) => item.file === active) ?? DOCS[0];
  const raw = rawFor(doc.file);
  const html = useMemo(() => (raw ? renderMarkdown(raw).html : '<p>This document has not been generated yet.</p>'), [raw]);
  const groups = [...new Set(DOCS.map((item) => item.group))];
  const visible = DOCS.filter((item) => item.title.toLowerCase().includes(query.toLowerCase()) || item.id.includes(query));

  return (
    <div className="docs">
      <header className="docs-header">
        <div className="docs-shell docs-header-inner">
          <a className="docs-brand" href={`${BASE}`}>
            <HD2LabMark size={20} />
            <span>HD<sup>2</sup>LAB</span>
            <em>Rúna Docs</em>
          </a>
          <nav className="docs-topnav">
            <a href={`${BASE}`}>Product</a>
            <a href={`${BASE}app/`}>App</a>
            <a href={`${BASE}report/`}>Engineering</a>
            <a href={`${BASE}qa/`}>QA</a>
            <a href={`${BASE}benchmark/`}>Benchmark</a>
            <a href="https://github.com/HyangDan2/PKPilot0025">GitHub ↗</a>
          </nav>
          <button type="button" className="btn btn-sm" onClick={() => window.print()}>Print / PDF</button>
        </div>
      </header>
      <div className="docs-body">
        <aside className="docs-nav" aria-label="Documents">
          <label className="docs-search">
            <Icon name="search" size={13} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search documents" aria-label="Search documents" />
          </label>
          {groups.map((group) => (
            <div className="docs-group" key={group}>
              <h2>{group}</h2>
              <ul>
                {visible
                  .filter((item) => item.group === group)
                  .map((item) => (
                    <li key={item.file}>
                      <button type="button" className={item.file === active ? 'is-active' : ''} onClick={() => setActive(item.file)}>
                        <span>{item.id}</span>
                        {item.title}
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </aside>
        <main className="docs-content" id="main">
          <div className="docs-content-head">
            <p className="docs-eyebrow">Document {doc.id} · v0.1.0</p>
            <h1>{doc.title}</h1>
            {raw ? (
              <a className="docs-raw" href={`https://github.com/HyangDan2/PKPilot0025/blob/beta/docs/${doc.file}`} target="_blank" rel="noreferrer noopener">
                View source <Icon name="external" size={12} />
              </a>
            ) : null}
          </div>
          <article className="markdown docs-article" dangerouslySetInnerHTML={{ __html: html }} />
          <footer className="docs-foot">
            <a href={`${BASE}report/`}>Engineering dashboard →</a>
            <a href={`${BASE}qa/`}>QA dashboard →</a>
            <span>HD2Lab · hyperdimensionaldesignlab@gmail.com</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
