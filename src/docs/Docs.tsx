import { useMemo, useState } from 'react';
import { HD2LabMark } from '../brand/Logo';
import { Icon } from '../ui/Icons';
import { renderMarkdown } from '../ui/Markdown';
import { useI18n } from '../i18n/I18nProvider';
import { LocaleSwitch } from '../i18n/LocaleSwitch';
import { usePageTitle } from '../i18n/usePageTitle';
import { ThemeSwitch } from '../theme/ThemeSwitch';
import '../styles/docs.css';

const BASE = import.meta.env.BASE_URL;

const DOCS: Array<{ id: string; file: string; group: 'product' | 'engineering' | 'manuals' | 'evidence' }> = [
  { id: '01', file: '01-product-overview.md', group: 'product' },
  { id: '02', file: '02-architecture.md', group: 'product' },
  { id: '03', file: '03-design-system.md', group: 'product' },
  { id: '04', file: '04-agent-runtime.md', group: 'engineering' },
  { id: '05', file: '05-tool-guide.md', group: 'engineering' },
  { id: '06', file: '06-provider-integration.md', group: 'engineering' },
  { id: '07', file: '07-workspace-persistence.md', group: 'engineering' },
  { id: '08', file: '08-security.md', group: 'engineering' },
  { id: '09', file: '09-user-manual.md', group: 'manuals' },
  { id: '10', file: '10-developer-manual.md', group: 'manuals' },
  { id: '11', file: '11-deployment.md', group: 'manuals' },
  { id: '12', file: '12-performance-report.md', group: 'evidence' },
  { id: '13', file: '13-benchmark-report.md', group: 'evidence' },
  { id: '14', file: '14-qa-report.md', group: 'evidence' },
  { id: '15', file: '15-closure-report.md', group: 'evidence' },
];

const GROUPS = ['product', 'engineering', 'manuals', 'evidence'] as const;

const rawFiles = import.meta.glob('../../docs/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

function rawFor(file: string): string | undefined {
  const entry = Object.entries(rawFiles).find(([path]) => path.endsWith(`/${file}`));
  return entry?.[1];
}

export function Docs() {
  const { t } = useI18n();
  usePageTitle(t('docs.meta.title'));
  const [active, setActive] = useState(DOCS[0].file);
  const [query, setQuery] = useState('');
  const doc = DOCS.find((item) => item.file === active) ?? DOCS[0];
  const raw = rawFor(doc.file);
  const html = useMemo(
    () => (raw ? renderMarkdown(raw).html : `<p>${t('docs.notGenerated')}</p>`),
    [raw, t],
  );
  const visible = DOCS.filter((item) => {
    const title = t(`docs.doc.${item.id}`);
    return (
      title.toLowerCase().includes(query.toLowerCase()) ||
      item.id.includes(query) ||
      item.file.toLowerCase().includes(query.toLowerCase())
    );
  });

  return (
    <div className="docs">
      <header className="docs-header">
        <div className="docs-shell docs-header-inner">
          <a className="docs-brand" href={`${BASE}`}>
            <HD2LabMark size={20} />
            <span>HD2Lab</span>
            <em>{t('docs.brand')}</em>
          </a>
          <nav className="docs-topnav" aria-label={t('docs.navLabel')}>
            <a href={`${BASE}`}>{t('docs.nav.product')}</a>
            <a href={`${BASE}app/`}>{t('docs.nav.app')}</a>
            <a href={`${BASE}report/`}>{t('nav.report')}</a>
            <a href={`${BASE}qa/`}>{t('nav.qa')}</a>
            <a href={`${BASE}benchmark/`}>{t('nav.benchmark')}</a>
            <a href="https://github.com/HyangDan2/PKPilot0025">{t('nav.github')} ↗</a>
          </nav>
          <div className="docs-tools">
            <LocaleSwitch />
            <ThemeSwitch />
            <button type="button" className="btn btn-sm" onClick={() => window.print()}>
              {t('docs.print')}
            </button>
          </div>
        </div>
      </header>
      <div className="docs-body">
        <aside className="docs-nav" aria-label={t('docs.documents')}>
          <label className="docs-search">
            <Icon name="search" size={13} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('docs.search')}
              aria-label={t('docs.search')}
            />
          </label>
          {GROUPS.map((group) => (
            <div className="docs-group" key={group}>
              <h2>{t(`docs.group.${group}`)}</h2>
              <ul>
                {visible
                  .filter((item) => item.group === group)
                  .map((item) => (
                    <li key={item.file}>
                      <button
                        type="button"
                        className={item.file === active ? 'is-active' : ''}
                        onClick={() => setActive(item.file)}
                      >
                        <span>{item.id}</span>
                        {t(`docs.doc.${item.id}`)}
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </aside>
        <main className="docs-content" id="main">
          <div className="docs-content-head">
            <p className="docs-eyebrow">{t('docs.document', { id: doc.id, version: '0.3.0' })}</p>
            <h1>{t(`docs.doc.${doc.id}`)}</h1>
            {raw ? (
              <a
                className="docs-raw"
                href={`https://github.com/HyangDan2/PKPilot0025/blob/main/docs/${doc.file}`}
                target="_blank"
                rel="noreferrer noopener"
              >
                {t('docs.source')} <Icon name="external" size={12} />
              </a>
            ) : null}
          </div>
          <p className="docs-notice">
            <Icon name="info" size={13} /> {t('docs.notice')}
          </p>
          <article className="markdown docs-article" dangerouslySetInnerHTML={{ __html: html }} />
          <footer className="docs-foot">
            <a href={`${BASE}report/`}>{t('docs.foot.engineering')} →</a>
            <a href={`${BASE}qa/`}>{t('docs.foot.qa')} →</a>
            <span>HD2Lab · hyperdimensionaldesignlab@gmail.com</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
