import { useI18n } from '../i18n/I18nProvider';
import { RunaLogo } from '../brand/Logo';
import { Icon } from '../ui/Icons';
import type { AppSettings, ThemeMode } from './settings';
import type { SessionRecord, Workspace } from '../storage/workspaceStore';
import type { ExecutionMode } from '../agent/executionMode';

type Readiness = { state: 'notConfigured' | 'needsKey' | 'unverified' | 'ready' | 'failed'; provider?: { name: string; modelId: string } };

const READINESS_KEY: Record<Readiness['state'], string> = {
  ready: 'readiness.ready',
  needsKey: 'readiness.needsKey',
  unverified: 'readiness.unverified',
  failed: 'readiness.failed',
  notConfigured: 'readiness.notConfigured',
};

export function Header({
  workspaces,
  workspace,
  session,
  settings,
  readiness,
  onWorkspaceChange,
  onOpenSettings,
  onOpenHelp,
  onToggleSidebar,
  onToggleInspector,
  onThemeChange,
  sidebarCollapsed,
  inspectorCollapsed,
  readOnly,
  mode,
  onRequestMode,
}: {
  workspaces: Workspace[];
  workspace?: Workspace;
  session?: SessionRecord;
  settings: AppSettings;
  readiness: Readiness;
  onWorkspaceChange: (id: string) => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  onThemeChange: (theme: ThemeMode) => void;
  sidebarCollapsed: boolean;
  inspectorCollapsed: boolean;
  readOnly: boolean;
  mode: ExecutionMode;
  onRequestMode: (mode: ExecutionMode) => void;
}) {
  const { t } = useI18n();
  const nextTheme: ThemeMode = settings.theme === 'dark' ? 'light' : settings.theme === 'light' ? 'system' : 'dark';
  const themeIcon = settings.theme === 'dark' ? 'moon' : settings.theme === 'light' ? 'sun' : 'monitor';
  const provider = readiness.provider;
  const dotClass = readiness.state === 'ready' ? 'dot-ok' : readiness.state === 'failed' ? 'dot-danger' : readiness.state === 'needsKey' ? 'dot-warn' : '';

  return (
    <header className="app-header">
      <div className="header-brand">
        <button
          type="button"
          className="icon-btn header-panel-toggle"
          onClick={onToggleSidebar}
          aria-label={sidebarCollapsed ? t('sidebar.expand') : t('sidebar.collapse')}
          title={sidebarCollapsed ? t('sidebar.expand') : t('sidebar.collapse')}
        >
          <Icon name="panelLeft" />
        </button>
        <a className="brand-link" href={import.meta.env.BASE_URL} aria-label={`${t('app.name')} — ${t('nav.home')}`}>
          <RunaLogo size={24} showBrand={false} productName={t('app.name')} />
        </a>
        <span className="header-divider" aria-hidden="true" />
        <label className="workspace-picker">
          <span className="sr-only">{t('header.workspace')}</span>
          <Icon name="folder" />
          <select value={workspace?.id ?? ''} onChange={(event) => onWorkspaceChange(event.target.value)} aria-label={t('header.workspace')}>
            {workspaces.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <Icon name="chevronDown" />
        </label>
        {session ? <span className="header-session" title={session.title}>{session.title}</span> : null}
        {readOnly ? (
          <span className="badge badge-warn" data-testid="readonly-badge" title={t('sidebar.lockHeld')}>
            <Icon name="lock" size={12} /> {t('sidebar.readOnly')}
          </span>
        ) : null}
      </div>

      <div className="header-actions">
        <span className="header-model" title={provider ? `${provider.name} · ${provider.modelId}` : t('settings.noProviders')}>
          <Icon name="sparkle" size={14} />
          <span className="header-model-text">{mode === 'mock' ? 'runa-mock' : provider ? provider.modelId : t('readiness.notConfigured')}</span>
        </span>
        <button
          type="button"
          className={`mode-toggle ${mode === 'mock' ? 'is-mock' : 'is-real'}`}
          data-testid="mode-toggle"
          data-mode={mode}
          onClick={() => onRequestMode(mode === 'mock' ? 'real' : 'mock')}
          aria-label={mode === 'mock' ? t('mode.switchToReal') : t('mode.switchToMock')}
          title={mode === 'mock' ? t('mode.switchToReal') : t('mode.switchToMock')}
        >
          <span className="dot" />
          {mode === 'mock' ? t('mode.mock') : t('mode.real')}
        </button>
        {mode === 'mock' ? null : (
          <span data-testid="readiness" className={`badge readiness-badge readiness-${readiness.state}`} title={t('header.readiness')}>
            <span className={`dot ${dotClass}`} />
            {t(READINESS_KEY[readiness.state])}
          </span>
        )}
        <button
          type="button"
          className="icon-btn"
          onClick={() => onThemeChange(nextTheme)}
          aria-label={`${t('header.theme')}: ${t(`common.${settings.theme === 'system' ? 'select' : settings.theme}`) ?? settings.theme}`}
          title={`${t('header.theme')} · ${settings.theme}`}
        >
          <Icon name={themeIcon} />
        </button>
        <button type="button" className="icon-btn" onClick={onOpenHelp} aria-label={t('tutorial.title')} title={t('tutorial.title')}>
          <Icon name="help" />
        </button>
        <button type="button" className="icon-btn" data-testid="open-settings" onClick={onOpenSettings} aria-label={t('header.settings')} title={t('header.settings')}>
          <Icon name="settings" />
        </button>
        <button
          type="button"
          className="icon-btn header-panel-toggle"
          onClick={onToggleInspector}
          aria-label={t('header.inspector')}
          title={t('header.inspector')}
          aria-expanded={!inspectorCollapsed}
        >
          <Icon name="panelRight" />
        </button>
      </div>
    </header>
  );
}
