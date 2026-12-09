import { useMemo, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import { LOCALES, LOCALE_LABELS, type Locale } from '../i18n';
import { Icon } from '../ui/Icons';
import { Modal } from '../ui/Modal';
import { ALL_TOOLS } from '../tools';
import { formatBytes } from './format';
import {
  getProviderKey,
  hasProviderKey,
  newProviderId,
  type AppSettings,
  type ProviderProfile,
  type ThemeMode,
} from './settings';
import { listModels, probeCapabilities } from '../agent/provider';
import { AgentError, ERROR_I18N_KEY } from '../agent/errors';
import { redact } from '../agent/redact';
import type { Workspace } from '../storage/workspaceStore';
import pkg from '../../package.json';

type Category = 'general' | 'appearance' | 'language' | 'provider' | 'models' | 'runtime' | 'tools' | 'workspace' | 'privacy' | 'about';

type StorageInfo = { usage: number; quota: number; percent: number } | null;

export function SettingsDialog({
  open,
  onClose,
  settings,
  onUpdate,
  onProviderKey,
  onClearData,
  onExportAll,
  onImportAll,
  onImportWorkspace,
  onExportWorkspace,
  workspaces,
  storage,
  onStartTutorial,
  onRestartOnboarding,
}: {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onProviderKey: (providerId: string, key: string) => void;
  onClearData: () => Promise<void>;
  onExportAll: () => Promise<void>;
  onImportAll: (file: File) => Promise<void>;
  onImportWorkspace: (file: File) => Promise<void>;
  onExportWorkspace: () => Promise<void>;
  workspaces: Workspace[];
  storage: StorageInfo;
  onStartTutorial: () => void;
  onRestartOnboarding: () => void;
}) {
  const { t, locale, setLocale } = useI18n();
  const [category, setCategory] = useState<Category>('general');
  const categories: Array<{ id: Category; label: string; icon: string }> = [
    { id: 'general', label: t('settings.general'), icon: 'settings' },
    { id: 'appearance', label: t('settings.appearance'), icon: 'sun' },
    { id: 'language', label: t('settings.language'), icon: 'globe' },
    { id: 'provider', label: t('settings.provider'), icon: 'key' },
    { id: 'models', label: t('settings.models'), icon: 'sparkle' },
    { id: 'runtime', label: t('settings.runtime'), icon: 'zap' },
    { id: 'tools', label: t('settings.tools'), icon: 'terminal' },
    { id: 'workspace', label: t('settings.workspace'), icon: 'folder' },
    { id: 'privacy', label: t('settings.privacy'), icon: 'shield' },
    { id: 'about', label: t('settings.about'), icon: 'info' },
  ];

  return (
    <Modal open={open} onClose={onClose} title={t('settings.title')} size="lg" closeLabel={t('common.close')}>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t('settings.title')}>
          {categories.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`settings-nav-item ${category === item.id ? 'is-active' : ''}`}
              onClick={() => setCategory(item.id)}
              aria-current={category === item.id}
            >
              <Icon name={item.icon as never} size={15} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="settings-content">
          {category === 'general' ? (
            <section className="settings-section">
              <h3>{t('settings.general')}</h3>
              <div className="setting-row">
                <div>
                  <strong>{t('onboarding.title')}</strong>
                  <p className="field-hint">{t('onboarding.welcomeBody')}</p>
                </div>
                <button type="button" className="btn" onClick={onRestartOnboarding}>
                  {t('common.restart')}
                </button>
              </div>
              <div className="setting-row">
                <div>
                  <strong>{t('tutorial.title')}</strong>
                  <p className="field-hint">{t('tutorial.workspaceNote')}</p>
                </div>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    onClose();
                    onStartTutorial();
                  }}
                >
                  {t('tutorial.start')}
                </button>
              </div>
            </section>
          ) : null}

          {category === 'appearance' ? (
            <section className="settings-section">
              <h3>{t('settings.appearance')}</h3>
              <fieldset className="segmented">
                <legend>{t('settings.theme')}</legend>
                {(['dark', 'light', 'system'] as ThemeMode[]).map((theme) => (
                  <label key={theme} className={`segment ${settings.theme === theme ? 'is-active' : ''}`}>
                    <input
                      type="radio"
                      name="theme"
                      value={theme}
                      checked={settings.theme === theme}
                      onChange={() => onUpdate({ theme })}
                    />
                    <Icon name={theme === 'dark' ? 'moon' : theme === 'light' ? 'sun' : 'monitor'} size={14} />
                    <span>{t(`common.${theme}`)}</span>
                  </label>
                ))}
              </fieldset>
              <p className="field-hint">{t('settings.themeHint')}</p>
            </section>
          ) : null}

          {category === 'language' ? (
            <section className="settings-section">
              <h3>{t('settings.language')}</h3>
              <label className="field">
                <span className="field-label">{t('settings.locale')}</span>
                <select
                  className="select"
                  value={locale}
                  onChange={(event) => {
                    const next = event.target.value as Locale;
                    setLocale(next);
                    onUpdate({ locale: next });
                  }}
                >
                  {LOCALES.map((item) => (
                    <option key={item} value={item}>
                      {LOCALE_LABELS[item]}
                    </option>
                  ))}
                </select>
              </label>
              <p className="field-hint">{t('settings.localeHint')}</p>
            </section>
          ) : null}

          {category === 'provider' ? (
            <ProviderSettings settings={settings} onUpdate={onUpdate} onProviderKey={onProviderKey} />
          ) : null}

          {category === 'models' ? <ModelsSettings settings={settings} onUpdate={onUpdate} /> : null}

          {category === 'runtime' ? (
            <section className="settings-section">
              <h3>{t('settings.runtime')}</h3>
              <div className="form-grid">
                <label className="field">
                  <span className="field-label">{t('settings.maxIterations')}</span>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={20}
                    value={settings.runtime.maxIterations}
                    onChange={(event) =>
                      onUpdate({ runtime: { ...settings.runtime, maxIterations: Math.max(1, Math.min(20, Number(event.target.value) || 1)) } })
                    }
                  />
                </label>
                <label className="field">
                  <span className="field-label">{t('settings.runTimeout')}</span>
                  <input
                    className="input"
                    type="number"
                    min={30}
                    max={900}
                    value={Math.round(settings.runtime.runTimeoutMs / 1000)}
                    onChange={(event) =>
                      onUpdate({ runtime: { ...settings.runtime, runTimeoutMs: Math.max(30, Math.min(900, Number(event.target.value) || 30)) * 1000 } })
                    }
                  />
                </label>
                <label className="field">
                  <span className="field-label">{t('settings.toolTimeout')}</span>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={120}
                    value={Math.round(settings.runtime.toolTimeoutMs / 1000)}
                    onChange={(event) =>
                      onUpdate({ runtime: { ...settings.runtime, toolTimeoutMs: Math.max(1, Math.min(120, Number(event.target.value) || 1)) * 1000 } })
                    }
                  />
                </label>
              </div>
              <p className="field-hint">{t('settings.maxIterationsHint')}</p>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.runtime.autoApproveReads}
                  onChange={(event) => onUpdate({ runtime: { ...settings.runtime, autoApproveReads: event.target.checked } })}
                />
                <span>{t('settings.autoApproveReads')}</span>
              </label>
              <label className="field">
                <span className="field-label">{t('settings.allowlist')}</span>
                <textarea
                  className="textarea mono"
                  rows={5}
                  value={settings.runtime.allowlist.join('\n')}
                  onChange={(event) =>
                    onUpdate({
                      runtime: {
                        ...settings.runtime,
                        allowlist: event.target.value
                          .split(/\r?\n|,/)
                          .map((host) => host.trim())
                          .filter(Boolean),
                      },
                    })
                  }
                  placeholder="api.example.com"
                />
                <span className="field-hint">{t('settings.allowlistHint')}</span>
              </label>
            </section>
          ) : null}

          {category === 'tools' ? (
            <section className="settings-section">
              <h3>{t('settings.tools')}</h3>
              <p className="field-hint">{t('settings.httpPolicy')}: {t('settings.allowlistHint')}</p>
              <ul className="tool-policy-list">
                {ALL_TOOLS.map((tool) => (
                  <li key={tool.name}>
                    <div className="tool-policy-head">
                      <code>{tool.name}</code>
                      <span className={`badge ${tool.permission === 'external' ? 'badge-warn' : tool.permission === 'write' ? 'badge-accent' : ''}`}>{tool.permission}</span>
                    </div>
                    <p>{tool.description}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {category === 'workspace' ? (
            <section className="settings-section">
              <h3>{t('settings.workspace')}</h3>
              <ul className="workspace-settings-list">
                {workspaces.map((workspace) => (
                  <li key={workspace.id}>
                    <Icon name="layers" size={14} />
                    <span>{workspace.name}</span>
                    <small>{new Date(workspace.updatedAt).toLocaleDateString()}</small>
                  </li>
                ))}
              </ul>
              <div className="button-row">
                <button type="button" className="btn" onClick={() => void onExportWorkspace()}>
                  <Icon name="download" size={14} /> {t('sidebar.exportWorkspace')}
                </button>
                <label className="btn">
                  <Icon name="upload" size={14} /> {t('sidebar.importWorkspace')}
                  <input
                    type="file"
                    accept=".zip,application/zip"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void onImportWorkspace(file);
                      event.target.value = '';
                    }}
                  />
                </label>
              </div>
              {storage ? (
                <p className="field-hint">
                  {formatBytes(storage.usage)} / {formatBytes(storage.quota)} ({storage.percent}%)
                </p>
              ) : null}
              <p className="field-hint">{t('sidebar.storageNotice')}</p>
            </section>
          ) : null}

          {category === 'privacy' ? (
            <section className="settings-section">
              <h3>{t('settings.privacy')}</h3>
              <div className="notice">
                <Icon name="lock" size={16} />
                <p>{t('settings.keyMemoryOnly')}</p>
              </div>
              <div className="setting-row">
                <div>
                  <strong>{t('settings.dataTitle')}</strong>
                  <p className="field-hint">{t('settings.dataBody')}</p>
                </div>
              </div>
              <div className="button-row">
                <button type="button" className="btn" onClick={() => void onExportAll()}>
                  <Icon name="download" size={14} /> {t('settings.exportAll')}
                </button>
                <label className="btn">
                  <Icon name="upload" size={14} /> {t('settings.importAll')}
                  <input
                    type="file"
                    accept=".zip,application/zip"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void onImportAll(file);
                      event.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => {
                    if (window.confirm(`${t('settings.clearConfirmTitle')}\n\n${t('settings.clearConfirmBody')}`)) void onClearData();
                  }}
                >
                  <Icon name="trash" size={14} /> {t('settings.clearData')}
                </button>
              </div>
            </section>
          ) : null}

          {category === 'about' ? (
            <section className="settings-section">
              <h3>{t('settings.about')}</h3>
              <p className="field-hint">{t('settings.aboutBody')}</p>
              <dl className="kv">
                <dt>{t('settings.version')}</dt><dd>{pkg.version}</dd>
                <dt>{t('settings.license')}</dt><dd>MIT</dd>
                <dt>LangGraph.js</dt><dd>1.7.7</dd>
                <dt>@langchain/core</dt><dd>1.5.3</dd>
              </dl>
              <div className="link-row">
                <a href={`${import.meta.env.BASE_URL}report/`}>{t('nav.report')}</a>
                <a href={`${import.meta.env.BASE_URL}qa/`}>{t('nav.qa')}</a>
                <a href={`${import.meta.env.BASE_URL}benchmark/`}>{t('nav.benchmark')}</a>
                <a href={`${import.meta.env.BASE_URL}docs/`}>{t('nav.docs')}</a>
                <a href="https://github.com/HyangDan2/PKPilot0025" target="_blank" rel="noreferrer noopener">
                  GitHub
                </a>
              </div>
              <p className="field-hint">HD2Lab · hyperdimensionaldesignlab@gmail.com</p>
            </section>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

export function ProviderSettings({
  settings,
  onUpdate,
  onProviderKey,
}: {
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onProviderKey: (providerId: string, key: string) => void;
}) {
  const { t } = useI18n();
  const active = settings.providers.find((item) => item.id === settings.activeProviderId) ?? settings.providers[0];
  const [editing, setEditing] = useState<ProviderProfile | null>(active ?? null);
  const [name, setName] = useState(active?.name ?? 'My provider');
  const [baseUrl, setBaseUrl] = useState(active?.baseUrl ?? 'https://api.openai.com/v1');
  const [modelId, setModelId] = useState(active?.modelId ?? '');
  const [apiKey, setApiKey] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState<'test' | 'probe' | null>(null);
  const currentKey = hasProviderKey(editing?.id) ? getProviderKey(editing?.id) : undefined;

  const persist = (profile: ProviderProfile) => {
    const exists = settings.providers.some((item) => item.id === profile.id);
    const providers = exists ? settings.providers.map((item) => (item.id === profile.id ? profile : item)) : [...settings.providers, profile];
    onUpdate({ providers, activeProviderId: profile.id });
    setEditing(profile);
  };

  const save = () => {
    const id = editing?.id ?? newProviderId();
    const profile: ProviderProfile = {
      id,
      name: name.trim() || 'Provider',
      baseUrl: baseUrl.trim(),
      modelId: modelId.trim(),
      models: editing?.models ?? [],
      createdAt: editing?.createdAt ?? Date.now(),
      ...(editing?.lastConnection ? { lastConnection: editing.lastConnection } : {}),
      ...(editing?.capability ? { capability: editing.capability } : {}),
    };
    persist(profile);
    onProviderKey(id, apiKey || currentKey || '');
    setApiKey('');
    setStatus(t('settings.providerSaved'));
  };

  const test = async () => {
    if (!editing) return save();
    setBusy('test');
    setStatus(t('settings.testing'));
    try {
      const result = await listModels({ baseUrl, apiKey: apiKey || currentKey, timeoutMs: 20_000 });
      const profile: ProviderProfile = {
        ...editing,
        models: result.models,
        lastConnection: { status: 'ok', latencyMs: result.latencyMs, at: Date.now(), modelCount: result.models.length },
      };
      persist(profile);
      setStatus(`${t('settings.modelsFound', { count: result.models.length })} · ${result.latencyMs}ms`);
    } catch (error) {
      const kind = error instanceof AgentError ? error.kind : 'generic';
      const profile: ProviderProfile = {
        ...editing,
        lastConnection: { status: 'failed', at: Date.now(), error: redact((error as Error).message) },
      };
      persist(profile);
      setStatus(`${t(ERROR_I18N_KEY[kind] ?? 'errors.generic')} (${kind})`);
    } finally {
      setBusy(null);
    }
  };

  const probe = async () => {
    if (!editing || !modelId.trim()) return;
    setBusy('probe');
    setStatus(t('settings.testing'));
    try {
      const capability = await probeCapabilities({ baseUrl, apiKey: apiKey || currentKey, modelId: modelId.trim(), timeoutMs: 45_000 });
      persist({ ...editing, modelId: modelId.trim(), capability });
      setStatus(
        `${t('settings.streaming')}: ${capability.streaming} · ${t('settings.toolCalling')}: ${capability.toolCalling} (${capability.latencyMs}ms)`,
      );
    } catch (error) {
      const kind = error instanceof AgentError ? error.kind : 'generic';
      setStatus(`${t(ERROR_I18N_KEY[kind] ?? 'errors.generic')} (${kind})`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="settings-section">
      <h3>{t('settings.provider')}</h3>
      {settings.providers.length ? (
        <ul className="provider-list">
          {settings.providers.map((provider) => (
            <li key={provider.id} className={provider.id === settings.activeProviderId ? 'is-active' : ''}>
              <button
                type="button"
                className="provider-pick"
                onClick={() => {
                  setEditing(provider);
                  setName(provider.name);
                  setBaseUrl(provider.baseUrl);
                  setModelId(provider.modelId);
                  onUpdate({ activeProviderId: provider.id });
                }}
              >
                <span className="provider-name">{provider.name}</span>
                <span className="provider-url mono">{provider.baseUrl}</span>
                <span className={`badge ${provider.capability?.toolCalling === 'supported' ? 'badge-ok' : ''}`}>
                  {provider.capability?.toolCalling === 'supported' ? t('settings.capabilityVerified') : t('settings.capabilityUnverified')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="field-hint">{t('settings.noProviders')}</p>
      )}

      <div className="form-grid">
        <label className="field">
          <span className="field-label">{t('settings.displayName')}</span>
          <input className="input" data-testid="provider-name" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">{t('settings.modelId')}</span>
          <input className="input mono" data-testid="provider-model" value={modelId} onChange={(event) => setModelId(event.target.value)} placeholder="gpt-4o-mini" />
        </label>
        <label className="field field-wide">
          <span className="field-label">{t('settings.baseUrl')}</span>
          <input className="input mono" data-testid="provider-baseurl" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://api.openai.com/v1" />
          <span className="field-hint">{t('settings.baseUrlHint')}</span>
        </label>
        <label className="field field-wide">
          <span className="field-label">{t('settings.apiKey')}</span>
          <input
            className="input mono"
            data-testid="provider-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={currentKey ? '•••••••• (kept in memory)' : 'sk-…'}
          />
          <span className="field-hint">{t('settings.keyMemoryOnly')}</span>
        </label>
      </div>

      <div className="button-row">
        <button type="button" data-testid="provider-save" className="btn btn-primary" onClick={save}>
          <Icon name="check" size={14} /> {t('common.save')}
        </button>
        <button type="button" data-testid="provider-test" className="btn" onClick={() => void test()} disabled={busy !== null}>
          <Icon name="refresh" size={14} /> {busy === 'test' ? t('settings.testing') : t('settings.testConnection')}
        </button>
        <button type="button" data-testid="provider-probe" className="btn" onClick={() => void probe()} disabled={busy !== null || !modelId.trim()}>
          <Icon name="shield" size={14} /> {t('settings.capability')}
        </button>
        {editing ? (
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              onUpdate({ providers: settings.providers.filter((item) => item.id !== editing.id), activeProviderId: undefined });
              setEditing(null);
              setStatus(t('settings.providerRemoved'));
            }}
          >
            <Icon name="trash" size={14} /> {t('settings.deleteProvider')}
          </button>
        ) : null}
      </div>

      {status ? <p className="status-line" role="status">{status}</p> : null}
      {editing?.lastConnection ? (
        <p className="field-hint">
          {t('settings.connectionStatus')}: {editing.lastConnection.status}
          {editing.lastConnection.latencyMs ? ` · ${editing.lastConnection.latencyMs}ms` : ''}
          {editing.lastConnection.error ? ` · ${editing.lastConnection.error}` : ''}
        </p>
      ) : null}
      {editing?.capability ? (
        <dl className="kv">
          <dt>{t('settings.readiness')}</dt><dd>{editing.capability.toolCalling}</dd>
          <dt>{t('settings.streaming')}</dt><dd>{editing.capability.streaming}</dd>
          <dt>{t('settings.toolCalling')}</dt><dd>{editing.capability.toolCalling}</dd>
          <dt>{t('settings.connectionStatus')}</dt><dd>{new Date(editing.capability.checkedAt).toLocaleString()}</dd>
        </dl>
      ) : null}

      {editing?.models?.length ? (
        <>
          <h4>{t('settings.models')}</h4>
          <div className="model-chips">
            {editing.models.map((model) => (
              <button
                key={model}
                type="button"
                className={`model-chip ${model === modelId ? 'is-active' : ''}`}
                onClick={() => setModelId(model)}
              >
                {model}
              </button>
            ))}
          </div>
        </>
      ) : null}
      <p className="field-hint">{t('settings.modelHelp')}</p>
    </section>
  );
}

function ModelsSettings({ settings, onUpdate }: { settings: AppSettings; onUpdate: (patch: Partial<AppSettings>) => void }) {
  const { t } = useI18n();
  const providers = settings.providers;
  const [manual, setManual] = useState('');
  const active = providers.find((item) => item.id === settings.activeProviderId);
  const allModels = useMemo(() => {
    const set = new Set<string>();
    providers.forEach((provider) => provider.models.forEach((model) => set.add(model)));
    return [...set];
  }, [providers]);

  return (
    <section className="settings-section">
      <h3>{t('settings.models')}</h3>
      <label className="field">
        <span className="field-label">{t('settings.manualModel')}</span>
        <div className="inline-field">
          <input className="input mono" value={manual} onChange={(event) => setManual(event.target.value)} placeholder="my-local-model" />
          <button
            type="button"
            className="btn"
            disabled={!manual.trim() || !active}
            onClick={() => {
              if (!active) return;
              const model = manual.trim();
              onUpdate({
                providers: providers.map((provider) =>
                  provider.id === active.id
                    ? { ...provider, models: Array.from(new Set([...provider.models, model])), modelId: model }
                    : provider,
                ),
              });
              setManual('');
            }}
          >
            {t('settings.registerModel')}
          </button>
        </div>
      </label>
      <p className="field-hint">{t('settings.modelRegistered')}</p>
      <ul className="model-list">
        {allModels.map((model) => (
          <li key={model}>
            <span className="mono">{model}</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                active &&
                onUpdate({
                  providers: providers.map((provider) => (provider.id === active.id ? { ...provider, modelId: model } : provider)),
                })
              }
            >
              {t('common.select')}
            </button>
          </li>
        ))}
      </ul>
      {active ? (
        <dl className="kv">
          <dt>{t('settings.modelId')}</dt><dd className="mono">{active.modelId || '—'}</dd>
          <dt>{t('settings.readiness')}</dt><dd>{active.capability?.toolCalling ?? t('settings.capabilityUnverified')}</dd>
        </dl>
      ) : null}
    </section>
  );
}
