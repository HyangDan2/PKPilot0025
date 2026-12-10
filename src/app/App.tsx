import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isHumanMessage } from '@langchain/core/messages';
import { I18nProvider } from '../i18n/I18nProvider';
import { THEME_EVENT, wireThemeSync } from '../theme/theme';
import { usePageTitle } from '../i18n/usePageTitle';
import { useI18n } from '../i18n/I18nProvider';
import { Header } from './Header';
import { Sidebar } from './Sidebar';
import { Chat, messageTitle } from './Chat';
import { Inspector } from './Inspector';
import { SettingsDialog } from './Settings';
import { Onboarding } from './Onboarding';
import { SamplesDialog } from './Samples';
import { ApprovalDialog } from './Approval';
import { Tutorial } from './Tutorial';
import { Toasts, type Toast } from './Toasts';
import { Icon } from '../ui/Icons';
import { Modal } from '../ui/Modal';
import { MockBanner, MockBar } from './MockPanel';
import { MOCK_SCENARIOS, scenarioPrompt, type MockScenario } from '../agent/mockScenarios';
import { DEMO_WORKSPACE_ID, ensureDemoWorkspace, exportDemoWorkspace, isDemoWorkspace, resetDemoWorkspace } from './demoWorkspace';
import { modeFromSearch, DEMO_ID_PREFIX, DEMO_THREAD_PREFIX, type ExecutionMode } from '../agent/executionMode';
import { useAgentRuntime } from './useAgentRuntime';
import { useWorkspaceLock } from './useWorkspaceLock';
import { LockNotice } from './LockNotice';
import { FileViewer, type ViewerTarget } from './FileViewer';
import { isWriteAllowed, setWriteAllowed } from '../storage/writePolicy';
import {
  applyTheme,
  getProviderKey,
  loadSettings,
  readinessOf,
  saveSettings,
  setProviderKey,
  type AppSettings,
  type ThemeMode,
} from './settings';
import {
  clearAllData,
  createSession,
  createWorkspace,
  deletePath,
  deleteSession,
  deleteWorkspace,
  estimateStorage,
  exportAllData,
  exportWorkspaceZip,
  importAllData,
  importWorkspaceZip,
  listEntries,
  listSessions,
  listWorkspaces,
  readFileBlob,
  renameWorkspace,
  updateSession,
  writeFile,
  type FileEntry,
  type SessionRecord,
  type Workspace,
  MAX_UPLOAD_BYTES,
} from '../storage/workspaceStore';
import type { SampleDefinition } from './samples';
import { applyServiceWorkerUpdate, registerServiceWorker } from '../pwa';
import { formatBytes, uid } from './format';
import type { ApprovalDecision } from '../agent/state';
import type { AgentRuntime } from '../runtime/controller';

type StorageInfo = { usage: number; quota: number; percent: number } | null;

function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function App() {
  // The `?mode=mock` entry point must be applied in the *initial* state, not in
  // an effect: a first commit with the wrong mode would boot the other
  // workspace (and, before FIX-07, seed it before the lock existed).
  const [settings, setSettings] = useState<AppSettings>(() => {
    const loaded = loadSettings();
    const fromUrl = modeFromSearch(typeof window === 'undefined' ? '' : window.location.search);
    return fromUrl && fromUrl !== loaded.mode ? { ...loaded, mode: fromUrl } : loaded;
  });
  const [secretVersion, setSecretVersion] = useState(0);

  // `?mode=mock` is the landing page's demo entry point. It only ever selects
  // a mode; it never supplies a provider, a key or a workspace.
  useEffect(() => {
    const fromUrl = modeFromSearch(typeof window === 'undefined' ? '' : window.location.search);
    if (fromUrl) setSettings((current) => (current.mode === fromUrl ? current : { ...current, mode: fromUrl }));
  }, []);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    applyTheme(settings.theme);
  }, [settings.theme]);

  // The HD2Lab theme key is shared with every other route: follow a change
  // made on the landing page, the docs or another tab.
  useEffect(() => {
    wireThemeSync();
    const onChange = (event: Event) => {
      const next = (event as CustomEvent<{ theme?: ThemeMode }>).detail?.theme;
      if (next === 'light' || next === 'dark') {
        setSettings((current) => (current.theme === next ? current : { ...current, theme: next }));
      }
    };
    window.addEventListener(THEME_EVENT, onChange);
    return () => window.removeEventListener(THEME_EVENT, onChange);
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((current) => ({
      ...current,
      ...patch,
      runtime: patch.runtime ?? current.runtime,
      ui: patch.ui ?? current.ui,
    }));
  }, []);

  const handleProviderKey = useCallback((providerId: string, key: string) => {
    setProviderKey(providerId, key);
    setSecretVersion((value) => value + 1);
  }, []);

  return (
    <I18nProvider initialLocale={settings.locale} onChange={(locale) => updateSettings({ locale })}>
      <Shell
        settings={settings}
        updateSettings={updateSettings}
        secretVersion={secretVersion}
        onProviderKey={handleProviderKey}
      />
    </I18nProvider>
  );
}

function Shell({
  settings,
  updateSettings,
  secretVersion,
  onProviderKey,
}: {
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
  secretVersion: number;
  onProviderKey: (providerId: string, key: string) => void;
}) {
  const { t, locale } = useI18n();
  usePageTitle(t('app.meta.title'));
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState<string | undefined>(settings.activeWorkspaceId);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [sessionId, setSessionId] = useState<string | undefined>(settings.activeSessionId);
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [storage, setStorage] = useState<StorageInfo>(null);
  const [draft, setDraft] = useState('');
  const [attachments, setAttachments] = useState<Array<{ path: string; name: string; size: number }>>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(!settings.onboardingDone);
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [offline, setOffline] = useState(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  const [updateReady, setUpdateReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [mobilePanel, setMobilePanel] = useState<'workspace' | 'inspector' | null>(null);
  const [isMobile, setIsMobile] = useState(() => (typeof window !== 'undefined' ? window.matchMedia('(max-width: 900px)').matches : false));
  const [sidebarWidth, setSidebarWidth] = useState(settings.ui.sidebarWidth);
  const [inspectorWidth, setInspectorWidth] = useState(settings.ui.inspectorWidth);
  const [unreadApproval, setUnreadApproval] = useState(false);
  const [mockScenarioId, setMockScenarioId] = useState<string>('M01');
  const [fileTab, setFileTab] = useState<ViewerTarget | null>(null);
  const [showChat, setShowChat] = useState(true);
  const [pendingMode, setPendingMode] = useState<ExecutionMode | null>(null);
  const bootRef = useRef<string>('');
  const runtimeRef = useRef<AgentRuntime | null>(null);
  const mode = settings.mode;

  const workspace = workspaces.find((item) => item.id === workspaceId);
  const session = sessions.find((item) => item.id === sessionId);
  /**
   * The lock is requested for the workspace this tab is about to open, before
   * the workspace record exists in React state: the boot step itself writes
   * (seeding the demo workspace), so it waits for the lock to resolve.
   */
  const lockTargetId =
    workspaceId ??
    (mode === 'mock' ? DEMO_WORKSPACE_ID : settings.activeWorkspaceId ?? 'workspace-pending');
  const lock = useWorkspaceLock(lockTargetId, {
    beforeRelease: async () => {
      const active = runtimeRef.current;
      if (!active) return;
      for (let attempt = 0; attempt < 80 && active.getSnapshot().running; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    },
  });
  const readOnly = !lock.canWrite;
  /** UI lock message shown while another tab owns the workspace (not during the first acquisition). */
  const lockBlocked = lock.state === 'contended' || lock.state === 'error' || lock.state === 'released';
  const previousLockState = useRef(lock.state);
  const sendingRef = useRef(false);

  const pushToast = useCallback((kind: Toast['kind'], message: string) => {
    setToasts((current) => [...current.slice(-3), { id: uid('toast'), kind, message }]);
  }, []);

  const fileCount = useMemo(() => files.filter((file) => file.kind === 'file').length, [files]);
  const { runtime, snapshot, graph, loadError, lifecycle, retry: retryRuntime } = useAgentRuntime({
    workspace,
    session,
    settings,
    locale,
    secretVersion,
    fileCount,
  });
  if (runtimeRef.current !== runtime) runtimeRef.current = runtime;
  const activeReadyRef = useRef(lifecycle === 'ready');
  activeReadyRef.current = lifecycle === 'ready';
  const lockStateRef = useRef(lock.state);
  lockStateRef.current = lock.state;

  const refreshFiles = useCallback(async () => {
    if (!workspaceId) return;
    try {
      setFiles(await listEntries(workspaceId));
      setStorage(await estimateStorage());
    } catch (error) {
      setStorageError((error as Error).message);
    }
  }, [workspaceId]);

  const refreshSessions = useCallback(async (): Promise<SessionRecord[]> => {
    if (!workspaceId) return [];
    try {
      const list = await listSessions(workspaceId);
      setSessions(list);
      return list;
    } catch (error) {
      setStorageError((error as Error).message);
      return [];
    }
  }, [workspaceId]);

  // The storage gate follows the lock: the UI and IndexedDB agree on who may
  // write. Contended/error/acquiring keep it closed; an unsupported browser
  // allows writes and says so in the banner.
  useEffect(() => {
    setWriteAllowed(lock.canWrite, t('lock.contendedBody'));
  }, [lock.canWrite, t]);

  // Contended → held is the automatic recovery path: say so, without a reload.
  useEffect(() => {
    const previous = previousLockState.current;
    previousLockState.current = lock.state;
    if ((previous === 'contended' || previous === 'error') && lock.state === 'held') {
      pushToast('success', t('lock.recovered'));
    }
  }, [lock.state, pushToast, t]);

  // Boot: workspaces → sessions → files. Re-runs when the execution mode
  // changes, because Real and Mock use disjoint workspace/session sets. It
  // waits for the first lock attempt so the seeding writes happen only while
  // this tab owns the workspace.
  useEffect(() => {
    if (bootRef.current === mode) return;
    // `released` means "no workspace target yet" (e.g. real mode before the
    // stored workspace id is known); booting then would seed the wrong set.
    if (lock.state === 'acquiring' || lock.state === 'released') return;
    bootRef.current = mode;
    const maySeed = lock.canWrite;
    void (async () => {
      try {
        if (mode === 'mock') {
          const demo = await ensureDemoWorkspace({ seed: maySeed });
          setWorkspaces([demo.workspace]);
          setWorkspaceId(demo.workspace.id);
          setSessions([demo.session]);
          setSessionId(demo.session.id);
          updateSettings({ demoWorkspaceId: demo.workspace.id, demoSessionId: demo.session.id });
          return;
        }
        let list = (await listWorkspaces()).filter((item) => !isDemoWorkspace(item));
        if (list.length === 0) {
          if (maySeed) {
            const created = await createWorkspace('My workspace');
            list = [created];
          } else {
            // Read-only tab with nothing to show yet: do not write, just wait
            // for the owner tab to finish its own bootstrap.
            const now = Date.now();
            list = [{ id: 'readonly-placeholder', name: 'My workspace', createdAt: now, updatedAt: now }];
          }
        }
        setWorkspaces(list);
        const preferred = list.find((item) => item.id === settings.activeWorkspaceId) ?? list[0];
        setWorkspaceId(preferred.id);
        updateSettings({ activeWorkspaceId: preferred.id });
      } catch (error) {
        setStorageError((error as Error).message);
      }
    })();
  }, [mode, settings.activeWorkspaceId, updateSettings, lock.state, lock.canWrite]);

  const creatingSessionRef = useRef(false);
  useEffect(() => {
    if (!workspaceId) return;
    // Wait for the lock outcome: while the lock is still being requested we do
    // not know yet whether this tab may create anything.
    if (lock.state === 'acquiring') return;
    let cancelled = false;
    void (async () => {
      const list = await refreshSessions();
      if (cancelled) return;
      const preferred = list.find((item) => item.id === settings.activeSessionId) ?? list[0];
      if (preferred) {
        setSessionId(preferred.id);
      } else if (!lock.canWrite) {
        // Read-only tab with no session to show: browse in a synthetic one and
        // never persist that id.
        const now = Date.now();
        setSessions([{ id: 'readonly-session', workspaceId, title: t('sidebar.newSession'), createdAt: now, updatedAt: now, threadId: `readonly-${workspaceId}`, status: 'idle', messageCount: 0 }]);
        setSessionId('readonly-session');
      } else if (!creatingSessionRef.current) {
        // One creation per workspace, even if this effect re-runs while the
        // first create is still in flight (it otherwise forks the session).
        creatingSessionRef.current = true;
        try {
          const created = await createSession(workspaceId, t('sidebar.newSession'));
          if (cancelled) return;
          setSessions([created]);
          setSessionId(created.id);
        } catch (error) {
          setStorageError((error as Error).message);
        } finally {
          creatingSessionRef.current = false;
        }
      }
      await refreshFiles();
    })();
    return () => {
      cancelled = true;
    };
    }, [workspaceId, lock.state, lock.canWrite, t]);

  useEffect(() => {
    // A synthetic read-only session is a view, not a record: never persist it.
    if (sessionId && sessionId !== 'readonly-session') updateSettings({ activeSessionId: sessionId });
    setMobilePanel(null);
  }, [sessionId, updateSettings]);

  useEffect(() => {
    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    registerServiceWorker(() => setUpdateReady(true));
    const media = window.matchMedia('(max-width: 900px)');
    const onChange = () => setIsMobile(media.matches);
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    if (snapshot.pendingApproval?.length) setUnreadApproval(true);
  }, [snapshot.pendingApproval]);

  // Persist session status + title while runs progress. A read-only tab (or a
  // session record that just disappeared) must not raise: this is a background
  // bookkeeping write, never a user action.
  useEffect(() => {
    if (!session || session.id === 'readonly-session') return;
    if (!isWriteAllowed()) return;
    const messageCount = snapshot.messages.length;
    if (messageCount === 0 && snapshot.status === 'idle') return;
    void updateSession(session.id, {
      status: snapshot.status,
      messageCount,
      ...(snapshot.checkpoint.checkpointId ? { checkpointId: snapshot.checkpoint.checkpointId } : {}),
      ...(snapshot.error ? { lastError: snapshot.error.kind } : { lastError: undefined }),
    })
      .then(() => refreshSessions())
      .catch(() => undefined);
    }, [snapshot.status, snapshot.messages.length, session?.id, lock.canWrite]);

  const readiness = readinessOf(settings);
  const provider = readiness.provider;

  const openSettingsForProvider = () => {
    setSettingsOpen(true);
  };

  const handleSend = async (text: string) => {
    if (!lock.canWrite) {
      pushToast('warning', t('lock.blockedWrite', { action: t('chat.send') }));
      return;
    }
    if (sendingRef.current) return;
    if (mode !== 'mock') {
      if (!provider || !getProviderKey(provider.id)) {
        pushToast('warning', t('chat.noProvider'));
        setSettingsOpen(true);
        return;
      }
      if (readiness.state !== 'ready' && readiness.state !== 'unverified') {
        pushToast('warning', t('settings.capabilityUnverified'));
        setSettingsOpen(true);
        return;
      }
    }
    sendingRef.current = true;
    try {
      // The runtime is rebuilt when the workspace or session changes. Wait for
      // it to be *ready* (checkpoint restored) instead of dropping the send on
      // the floor — a send into a failed restore is refused, not queued.
      let active = runtimeRef.current;
      for (let attempt = 0; attempt < 80 && (!active || !activeReadyRef.current); attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        active = runtimeRef.current;
      }
      if (!active || !activeReadyRef.current) {
        pushToast('warning', loadError ? t('restore.blocked') : t('chat.thinking'));
        return;
      }
      if (active.getSnapshot().running) return;
      const notes = attachments.map((file) => `${file.path} (${formatBytes(file.size)})`);
      const firstTurn = !snapshot.messages.some((message) => isHumanMessage(message));
      setDraft('');
      setAttachments([]);
      if (firstTurn && session && session.id !== 'readonly-session') {
        await updateSession(session.id, { title: messageTitle(text) }).catch(() => undefined);
        await refreshSessions();
      }
      try {
        await active.send(text, notes);
      } catch (error) {
        pushToast('error', (error as Error).message);
      }
      await refreshFiles();
      await refreshSessions();
    } finally {
      sendingRef.current = false;
    }
  };

  const handleStop = () => {
    runtime?.cancel();
  };

  // Switching mode during a run would orphan the running graph, so the switch
  // is refused until the run is cancelled first.
  const requestMode = (next: ExecutionMode) => {
    if (next === mode) return;
    if (snapshot.running) {
      setPendingMode(next);
      return;
    }
    updateSettings({ mode: next });
  };

  const confirmModeSwitch = async () => {
    const next = pendingMode;
    setPendingMode(null);
    if (!next) return;
    const active = runtimeRef.current;
    active?.cancel();
    // The switch must not leave a cancelled-but-unwound run behind: wait until
    // the runtime reports that it is no longer running, and refuse the switch
    // if it will not stop (no silent cross-mode contamination).
    for (let attempt = 0; attempt < 120 && active?.getSnapshot().running; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    if (active?.getSnapshot().running) {
      pushToast('error', t('mode.cancelFailed'));
      return;
    }
    updateSettings({ mode: next });
  };

  const handleSelectScenario = (scenario: MockScenario) => {
    setMockScenarioId(scenario.id);
    setDraft(scenarioPrompt(scenario, locale));
  };

  const handleUseSamplePrompt = () => {
    const scenario = MOCK_SCENARIOS.find((item) => item.id === mockScenarioId) ?? MOCK_SCENARIOS[0];
    if (scenario) handleSelectScenario(scenario);
  };

  const handleResetDemo = async () => {
    if (!lock.canWrite) {
      pushToast('warning', t('lock.blockedWrite', { action: t('mode.reset') }));
      return;
    }
    if (!window.confirm(t('mode.resetConfirm'))) return;
    try {
      const demo = await resetDemoWorkspace();
      setWorkspaces([demo.workspace]);
      setWorkspaceId(demo.workspace.id);
      setSessions([demo.session]);
      setSessionId(demo.session.id);
      setFiles(await listEntries(demo.workspace.id));
      setDraft('');
      setAttachments([]);
      updateSettings({ demoWorkspaceId: demo.workspace.id, demoSessionId: demo.session.id });
      pushToast('success', t('mode.resetDone'));
    } catch (error) {
      pushToast('error', (error as Error).message);
    }
  };

  const handleExportDemo = async () => {
    try {
      const result = await exportDemoWorkspace();
      downloadBlob(`runa-demo-${Date.now()}.zip`, new Blob([result.zip as BlobPart], { type: 'application/zip' }));
      pushToast('success', `${t('mode.exportDone')} · ${result.files} files · ${formatBytes(result.bytes)}`);
    } catch (error) {
      pushToast('error', (error as Error).message);
    }
  };

  const handleResumeRun = () => {
    if (!lock.canWrite) {
      pushToast('warning', t('lock.blockedWrite', { action: t('restore.resume') }));
      return;
    }
    void runtime?.resumeInterrupted();
  };

  const handleRegenerate = async () => {
    if (!runtime || !lock.canWrite) {
      if (!lock.canWrite) pushToast('warning', t('lock.blockedWrite', { action: t('chat.regenerate') }));
      return;
    }
    try {
      await runtime.regenerate();
    } catch (error) {
      pushToast('error', (error as Error).message);
    }
    await refreshFiles();
  };

  const handleDecide = async (decisions: ApprovalDecision[]) => {
    if (!runtime) return;
    if (!lock.canWrite) {
      pushToast('warning', t('lock.blockedWrite', { action: t('approval.approve') }));
      return;
    }
    setUnreadApproval(false);
    try {
      await runtime.resume(decisions);
    } catch (error) {
      pushToast('error', (error as Error).message);
    }
    await refreshFiles().catch(() => undefined);
    await refreshSessions();
  };

  const handleUpload = async (list: File[]) => {
    if (!workspaceId || !lock.canWrite) return;
    for (const file of list) {
      if (file.size > MAX_UPLOAD_BYTES) {
        pushToast('error', `${file.name}: ${t('files.tooLarge')}`);
        continue;
      }
      const path = `attachments/${Date.now()}-${file.name.replace(/[^\w.\-가-힣ぁ-んァ-ン一-龥]/g, '_')}`;
      try {
        await writeFile(workspaceId, path, file, { mime: file.type || 'application/octet-stream' });
        setAttachments((current) => [...current, { path, name: file.name, size: file.size }]);
      } catch (error) {
        pushToast('error', (error as Error).message);
      }
    }
    await refreshFiles();
  };

  const handleDownloadFile = async (path: string) => {
    if (!workspaceId) return;
    try {
      const blob = await readFileBlob(workspaceId, path);
      downloadBlob(path.split('/').pop() ?? 'file', blob);
    } catch (error) {
      pushToast('error', (error as Error).message);
    }
  };

  const handleDeleteFile = async (path: string) => {
    if (!workspaceId || !lock.canWrite) return;
    if (!window.confirm(`${t('files.deleteConfirm')}\n${path}`)) return;
    try {
      await deletePath(workspaceId, path);
      await refreshFiles();
    } catch (error) {
      pushToast('error', (error as Error).message);
    }
  };

  const handleNewWorkspace = async () => {
    if (!lock.canWrite) {
      pushToast('warning', t('lock.blockedWrite', { action: t('sidebar.newWorkspace') }));
      return;
    }
    if (mode === 'mock') {
      pushToast('warning', t('mode.demoOnly'));
      return;
    }
    const created = await createWorkspace(`${t('sidebar.newWorkspace')} ${workspaces.length + 1}`);
    setWorkspaces(await listWorkspaces());
    setWorkspaceId(created.id);
    updateSettings({ activeWorkspaceId: created.id });
  };

  const handleRenameWorkspace = async () => {
    if (!workspace || mode === 'mock') return;
    const name = window.prompt(t('sidebar.renameWorkspace'), workspace.name);
    if (!name) return;
    await renameWorkspace(workspace.id, name);
    setWorkspaces(await listWorkspaces());
  };

  const handleDeleteWorkspace = async () => {
    if (!workspace) return;
    if (mode === 'mock') {
      await handleResetDemo();
      return;
    }
    if (!window.confirm(`${t('settings.clearConfirmTitle')}\n${workspace.name}`)) return;
    await deleteWorkspace(workspace.id);
    let list = await listWorkspaces();
    if (!list.length) {
      const created = await createWorkspace('My workspace');
      list = [created];
    }
    setWorkspaces(list);
    setWorkspaceId(list[0].id);
    updateSettings({ activeWorkspaceId: list[0].id });
  };

  const handleExportWorkspace = async () => {
    if (!workspace) return;
    try {
      const result = await exportWorkspaceZip(workspace.id);
      downloadBlob(`${workspace.name.replace(/\s+/g, '-')}.zip`, new Blob([result.zip as BlobPart], { type: 'application/zip' }));
      pushToast('success', `${result.files} files · ${formatBytes(result.bytes)}`);
    } catch (error) {
      pushToast('error', `${t('errors.exportFailed')}: ${(error as Error).message}`);
    }
  };

  const handleImportWorkspace = async (file: File) => {
    if (mode === 'mock') {
      pushToast('warning', t('mode.demoOnly'));
      return;
    }
    try {
      const result = await importWorkspaceZip(new Uint8Array(await file.arrayBuffer()));
      const list = await listWorkspaces();
      setWorkspaces(list);
      setWorkspaceId(result.workspace.id);
      updateSettings({ activeWorkspaceId: result.workspace.id });
      pushToast('success', `${result.workspace.name} · ${result.fileCount} files`);
    } catch (error) {
      pushToast('error', `${t('errors.importFailed')}: ${(error as Error).message}`);
    }
  };

  const handleNewSession = async () => {
    if (!workspaceId) return;
    if (!lock.canWrite) {
      pushToast('warning', t('lock.blockedWrite', { action: t('sidebar.newSession') }));
      return;
    }
    const created =
      mode === 'mock'
        ? await createSession(workspaceId, t('sidebar.newSession'), {
            id: `${DEMO_ID_PREFIX}session_${uid('x')}`,
            threadId: `${DEMO_THREAD_PREFIX}${uid('x')}`,
          })
        : await createSession(workspaceId, t('sidebar.newSession'));
    setSessions(await listSessions(workspaceId));
    setSessionId(created.id);
    setDraft('');
    setAttachments([]);
  };

  const handleDeleteSession = async (id: string) => {
    if (!workspaceId) return;
    if (!lock.canWrite) {
      pushToast('warning', t('lock.blockedWrite', { action: t('common.delete') }));
      return;
    }
    await deleteSession(id);
    const list = await refreshSessions();
    if (id === sessionId) {
      if (list.length) setSessionId(list[0].id);
      else {
        const created = await createSession(workspaceId, t('sidebar.newSession'));
        setSessions([created]);
        setSessionId(created.id);
      }
    }
  };

  const handleClearData = async () => {
    if (!lock.canWrite) {
      pushToast('warning', t('lock.blockedWrite', { action: t('settings.clearData') }));
      return;
    }
    if (mode === 'mock') {
      await handleResetDemo();
      return;
    }
    try {
      await clearAllData();
    } catch (error) {
      pushToast('error', (error as Error).message);
      return;
    }
    const created = await createWorkspace('My workspace');
    const list = [created];
    setWorkspaces(list);
    setWorkspaceId(created.id);
    const newSession = await createSession(created.id, t('sidebar.newSession'));
    setSessions([newSession]);
    setSessionId(newSession.id);
    setFiles([]);
    setStorage(await estimateStorage());
    pushToast('success', t('settings.clearData'));
  };

  const handleExportAll = async () => {
    try {
      const zip = await exportAllData();
      downloadBlob('runa-data.zip', new Blob([zip as BlobPart], { type: 'application/zip' }));
    } catch (error) {
      pushToast('error', `${t('errors.exportFailed')}: ${(error as Error).message}`);
    }
  };

  const handleImportAll = async (file: File) => {
    if (!lock.canWrite) {
      pushToast('warning', t('lock.blockedWrite', { action: t('settings.importAll') }));
      return;
    }
    try {
      const result = await importAllData(new Uint8Array(await file.arrayBuffer()));
      setWorkspaces(await listWorkspaces());
      await refreshSessions();
      await refreshFiles();
      pushToast('success', `${result.workspaces} workspaces / ${result.sessions} sessions`);
    } catch (error) {
      pushToast('error', `${t('errors.importFailed')}: ${(error as Error).message}`);
    }
  };

  const openSample = async (sample: SampleDefinition) => {
    // Put the prompt in the composer immediately so a later async state flush
    // cannot overwrite text the user has started typing.
    setDraft(sample.prompts[locale]);
    try {
      const created = await createWorkspace(t(sample.titleKey));
      for (const file of sample.files) {
        await writeFile(created.id, file.path, file.content, { mime: file.mime, overwrite: false });
      }
      const newSession = await createSession(created.id, t(sample.titleKey));
      setWorkspaces(await listWorkspaces());
      setWorkspaceId(created.id);
      updateSettings({ activeWorkspaceId: created.id });
      setSessions([newSession]);
      setSessionId(newSession.id);
      setFiles(await listEntries(created.id));
      setSamplesOpen(false);
      setOnboardingOpen(false);
      if (!settings.onboardingDone) updateSettings({ onboardingDone: true });
      pushToast('success', t('samples.created'));
    } catch (error) {
      pushToast('error', (error as Error).message);
    }
  };

  const toggleSidebar = () => {
    if (isMobile) {
      setMobilePanel((current) => (current === 'workspace' ? null : 'workspace'));
      return;
    }
    updateSettings({ ui: { ...settings.ui, sidebarCollapsed: !settings.ui.sidebarCollapsed } });
  };
  const toggleInspector = () => {
    if (isMobile) {
      setMobilePanel((current) => (current === 'inspector' ? null : 'inspector'));
      return;
    }
    updateSettings({ ui: { ...settings.ui, inspectorCollapsed: !settings.ui.inspectorCollapsed } });
  };

  const startResize = (side: 'left' | 'right', event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = side === 'left' ? sidebarWidth : inspectorWidth;
    // The persisted width must be the width the drag actually ended on, not the
    // value captured when the handler was created — otherwise the panel snaps
    // back after every resize.
    let latest = startWidth;
    const onMove = (move: PointerEvent) => {
      const delta = side === 'left' ? move.clientX - startX : startX - move.clientX;
      const next = Math.min(side === 'left' ? 420 : 520, Math.max(200, startWidth + delta));
      latest = next;
      if (side === 'left') setSidebarWidth(next);
      else setInspectorWidth(next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      updateSettings({
        ui: {
          ...settings.ui,
          ...(side === 'left' ? { sidebarWidth: latest } : { inspectorWidth: latest }),
        },
      });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const exportTrace = () => {
    if (!runtime) return;
    const trace = runtime.buildTraceExport();
    downloadBlob(`runa-trace-${Date.now()}.json`, new Blob([JSON.stringify(trace, null, 2)], { type: 'application/json' }));
  };

  const themeChange = (theme: ThemeMode) => updateSettings({ theme });

  const style = {
    '--sidebar-w': `${sidebarWidth}px`,
    '--inspector-w': `${inspectorWidth}px`,
  } as React.CSSProperties;

  return (
    <div
      className={`app ${settings.ui.sidebarCollapsed ? 'sidebar-collapsed' : ''} ${settings.ui.inspectorCollapsed ? 'inspector-collapsed' : ''} ${mobilePanel ? `mobile-${mobilePanel}` : ''}`}
      style={style}
      data-lock-state={lock.state}
      data-runtime-lifecycle={lifecycle}
    >
      <Header
        workspaces={workspaces}
        workspace={workspace}
        session={session}
        settings={settings}
        readiness={readiness}
        onWorkspaceChange={(id) => {
          setWorkspaceId(id);
          updateSettings({ activeWorkspaceId: id });
        }}
        onOpenSettings={openSettingsForProvider}
        onOpenHelp={() => setTutorialOpen(true)}
        onToggleSidebar={toggleSidebar}
        onToggleInspector={toggleInspector}
        sidebarCollapsed={settings.ui.sidebarCollapsed}
        inspectorCollapsed={settings.ui.inspectorCollapsed}
        readOnly={readOnly}
        mode={mode}
        onRequestMode={requestMode}
      />

      {mode === 'mock' ? <MockBanner running={snapshot.running} /> : null}
      <LockNotice lock={lock} onRetry={lock.retry} />

      {offline ? (
        <div className="banner banner-offline" role="alert">
          <Icon name="globe" size={15} />
          <span><strong>{t('offline.title')}</strong> {t('offline.body')}</span>
        </div>
      ) : null}
      {updateReady ? (
        <div className="banner banner-update" role="status">
          <Icon name="refresh" size={15} />
          <span><strong>{t('update.title')}</strong> {t('update.body')}</span>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => void applyServiceWorkerUpdate()}>
            {t('update.reload')}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setUpdateReady(false)}>
            {t('update.later')}
          </button>
        </div>
      ) : null}
      {storageError ? (
        <div className="banner banner-error" role="alert">
          <Icon name="alert" size={15} />
          <span>{storageError}</span>
        </div>
      ) : null}

      <div className="app-body">
        <div className={`sidebar-shell ${mobilePanel === 'workspace' ? 'is-open' : ''}`} data-tour="sidebar">
          <Sidebar
            workspaces={workspaces}
            workspace={workspace}
            sessions={sessions}
            activeSession={session}
            files={files}
            storage={storage}
            onSelectWorkspace={(id) => {
              setWorkspaceId(id);
              updateSettings({ activeWorkspaceId: id });
            }}
            onNewWorkspace={() => void handleNewWorkspace()}
            onRenameWorkspace={() => void handleRenameWorkspace()}
            onDeleteWorkspace={() => void handleDeleteWorkspace()}
            onExportWorkspace={() => void handleExportWorkspace()}
            onImportWorkspace={(file) => void handleImportWorkspace(file)}
            onNewSession={() => void handleNewSession()}
            onSelectSession={setSessionId}
            onDeleteSession={(id) => void handleDeleteSession(id)}
            onUploadFiles={(list) => void handleUpload(list)}
            onDownloadFile={(path) => void handleDownloadFile(path)}
            onDeleteFile={(path) => void handleDeleteFile(path)}
            onOpenFile={(path) => {
              setFileTab({ path, name: path.split('/').pop() ?? path });
              setShowChat(false);
            }}
            onOpenSamples={() => setSamplesOpen(true)}
            readOnly={readOnly}
          />
        </div>
        <div className="resizer resizer-left" role="separator" aria-orientation="vertical" aria-label={t('sidebar.resize')} onPointerDown={(event) => startResize('left', event)} />

        <main className="main-area" data-tour="chat">
          <div className="main-column">
            {fileTab ? (
              <div className="main-tabs" role="tablist" aria-label={t('viewer.title')} data-testid="main-tabs">
                <button
                  type="button"
                  role="tab"
                  aria-selected={showChat}
                  data-testid="tab-chat"
                  className={`main-tab ${showChat ? 'is-active' : ''}`}
                  onClick={() => setShowChat(true)}
                >
                  <Icon name="chat" size={13} /> {t('viewer.chat')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={!showChat}
                  data-testid="tab-file"
                  className={`main-tab ${!showChat ? 'is-active' : ''}`}
                  onClick={() => setShowChat(false)}
                  title={fileTab.path}
                >
                  <Icon name="file" size={13} /> {fileTab.name}
                  <span
                    className="main-tab-close"
                    role="button"
                    tabIndex={0}
                    aria-label={t('viewer.close')}
                    data-testid="tab-file-close"
                    onClick={(event) => {
                      event.stopPropagation();
                      setFileTab(null);
                      setShowChat(true);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.stopPropagation();
                        setFileTab(null);
                        setShowChat(true);
                      }
                    }}
                  >
                    <Icon name="close" size={11} />
                  </span>
                </button>
              </div>
            ) : null}
            {fileTab && !showChat ? (
              <FileViewer
                workspaceId={workspaceId}
                target={fileTab}
                onClose={() => {
                  setFileTab(null);
                  setShowChat(true);
                }}
                onDownload={(path) => void handleDownloadFile(path)}
                onCopyError={(message) => pushToast('error', message)}
              />
            ) : null}
            {mode === 'mock' && showChat ? (
              <MockBar
                scenarioId={mockScenarioId}
                onSelectScenario={handleSelectScenario}
                onUsePrompt={handleUseSamplePrompt}
                onReset={() => void handleResetDemo()}
                onExport={() => void handleExportDemo()}
                busy={snapshot.running}
              />
            ) : null}
            <div className={`chat-slot ${showChat ? 'is-active' : 'is-hidden'}`}>
            <Chat
            messages={snapshot.messages}
            toolTrace={snapshot.toolTrace}
            events={snapshot.events}
            streamingText={snapshot.streamingText}
            running={snapshot.running}
            status={snapshot.status}
            error={snapshot.error}
            draft={draft}
            setDraft={setDraft}
            attachments={attachments}
            onSend={(text) => void handleSend(text)}
            onStop={handleStop}
            onRegenerate={() => void handleRegenerate()}
            onAttach={(list) => void handleUpload(list)}
            onRemoveAttachment={(path) => setAttachments((current) => current.filter((item) => item.path !== path))}
            onOpenSettings={openSettingsForProvider}
            onOpenSamples={() => setSamplesOpen(true)}
            onOpenApproval={() => setUnreadApproval(true)}
            onResume={handleResumeRun}
            restoreError={loadError !== null}
            onNewSession={() => void handleNewSession()}
            readOnly={readOnly}
            hasProvider={mode === 'mock' ? true : Boolean(provider && getProviderKey(provider.id))}
            mode={mode}
            pendingApprovalCount={snapshot.pendingApproval?.length ?? 0}
            lifecycle={lifecycle}
            lockBlocked={lockBlocked}
            onRetryRestore={retryRuntime}
            />
            </div>
          </div>
        </main>

        <div className="resizer resizer-right" role="separator" aria-orientation="vertical" aria-label="Resize inspector" onPointerDown={(event) => startResize('right', event)} />
        <div className={`inspector-shell ${mobilePanel === 'inspector' ? 'is-open' : ''}`} data-tour="inspector">
          <Inspector snapshot={snapshot} graph={graph} session={session} onExportTrace={exportTrace} collapsed={!isMobile && settings.ui.inspectorCollapsed} />
        </div>
        {mobilePanel ? <button type="button" className="drawer-backdrop" aria-label={t('common.close')} onClick={() => setMobilePanel(null)} /> : null}
      </div>

      {pendingMode ? (
        <Modal
          open
          onClose={() => setPendingMode(null)}
          title={t('mode.switchRunningTitle')}
          size="sm"
          closeLabel={t('mode.stay')}
          footer={
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" data-testid="cancel-mode-switch" onClick={() => setPendingMode(null)}>
                {t('mode.stay')}
              </button>
              <button type="button" className="btn btn-danger" data-testid="confirm-mode-switch" onClick={() => void confirmModeSwitch()}>
                {t('mode.switch')}
              </button>
            </div>
          }
        >
          <p>{t('mode.switchRunning')}</p>
        </Modal>
      ) : null}

      {unreadApproval && snapshot.pendingApproval?.length ? (
        <ApprovalDialog pending={snapshot.pendingApproval} onDecide={(decisions) => void handleDecide(decisions)} />
      ) : null}

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onUpdate={updateSettings}
        onProviderKey={onProviderKey}
        onClearData={handleClearData}
        onExportAll={handleExportAll}
        onImportAll={handleImportAll}
        onImportWorkspace={handleImportWorkspace}
        onExportWorkspace={handleExportWorkspace}
        workspaces={workspaces}
        storage={storage}
        onStartTutorial={() => setTutorialOpen(true)}
        onRestartOnboarding={() => {
          setSettingsOpen(false);
          setOnboardingOpen(true);
        }}
      />

      <Onboarding
        open={onboardingOpen}
        onClose={() => {
          setOnboardingOpen(false);
          if (!settings.onboardingDone) updateSettings({ onboardingDone: true });
        }}
        settings={settings}
        onUpdate={updateSettings}
        onProviderKey={onProviderKey}
        onUseSample={() => {
          setOnboardingOpen(false);
          setSamplesOpen(true);
          if (!settings.onboardingDone) updateSettings({ onboardingDone: true });
        }}
        onStartDemo={() => {
          updateSettings({ mode: 'mock', onboardingDone: true });
          setOnboardingOpen(false);
        }}
        onFinish={() => updateSettings({ onboardingDone: true })}
      />

      <SamplesDialog open={samplesOpen} onClose={() => setSamplesOpen(false)} onOpenSample={(sample) => void openSample(sample)} />

      <Tutorial
        open={tutorialOpen}
        onClose={(finished) => {
          setTutorialOpen(false);
          if (finished) updateSettings({ tutorialDone: true });
        }}
      />

      <Toasts toasts={toasts} onDismiss={(id) => setToasts((current) => current.filter((toast) => toast.id !== id))} />

      <div className="mobile-dock" role="navigation" aria-label={t('mobile.panels')}>
        <button type="button" className={mobilePanel === 'workspace' ? 'is-active' : ''} onClick={() => setMobilePanel((current) => (current === 'workspace' ? null : 'workspace'))}>
          <Icon name="folder" size={16} /> {t('mobile.workspace')}
        </button>
        <button type="button" className={!mobilePanel ? 'is-active' : ''} onClick={() => setMobilePanel(null)}>
          <Icon name="chat" size={16} /> {t('mobile.chat')}
        </button>
        <button type="button" className={mobilePanel === 'inspector' ? 'is-active' : ''} onClick={() => setMobilePanel((current) => (current === 'inspector' ? null : 'inspector'))}>
          <Icon name="layers" size={16} /> {t('mobile.inspector')}
        </button>
      </div>
    </div>
  );
}
