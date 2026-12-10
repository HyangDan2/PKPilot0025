import { useCallback, useEffect, useRef, useState } from 'react';
import { AgentRuntime, type GraphStructure, type RuntimeSnapshot } from '../runtime/controller';
import { IndexedDbCheckpointSaver } from '../storage/checkpointSaver';
import { openAIToolSchemas } from '../tools';
import { createChatModel } from '../agent/modelFactory';
import { toAgentError, type AgentErrorKind } from '../agent/errors';
import { getProviderKey, type AppSettings } from './settings';
import { createToolWorkspace } from './toolWorkspace';
import type { SessionRecord, Workspace } from '../storage/workspaceStore';
import type { Locale } from '../i18n';
import { translate } from '../i18n';
import type { ExecutionMode } from '../agent/executionMode';

/**
 * Explicit readiness contract.
 *
 * `initializing` — the graph and its checkpoint are being built; the UI must
 *   not accept a send yet (a run started before the restore finishes would be
 *   silently dropped).
 * `ready` — the runtime holds an authoritative state snapshot.
 * `failed` — the restore failed (corrupt checkpoint, storage blocked). A send
 *   is refused (fail closed) until the user retries or starts a new session;
 *   `ready` is never reported in this state.
 */
export type RuntimeLifecycle = 'initializing' | 'ready' | 'failed';

function emptySnapshot(mode: ExecutionMode): RuntimeSnapshot {
  return {
    status: 'idle',
    mode,
    mock: null,
    nodes: {},
    events: [],
    streamingText: '',
    metrics: { llmCalls: 0, toolCalls: 0, iterations: 0 },
    tokens: { input: 0, output: 0, total: 0 },
    checkpoint: { status: 'idle' },
    pendingApproval: null,
    error: null,
    messages: [],
    iterations: 0,
    toolTrace: [],
    running: false,
    turnId: 0,
    pendingNodes: [],
  };
}

export function useAgentRuntime(args: {
  workspace?: Workspace;
  session?: SessionRecord;
  settings: AppSettings;
  locale: Locale;
  secretVersion: number;
  fileCount: number;
}): {
  runtime: AgentRuntime | null;
  snapshot: RuntimeSnapshot;
  graph: GraphStructure | null;
  /** Convenience alias of `lifecycle === 'ready'`. */
  ready: boolean;
  lifecycle: RuntimeLifecycle;
  loadError: { kind: AgentErrorKind; message: string } | null;
  /** Rebuild the runtime against the same session (manual recovery). */
  retry: () => void;
} {
  const { workspace, session, settings, locale, fileCount } = args;
  const mode: ExecutionMode = settings.mode;
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>(() => emptySnapshot(mode));
  const [graph, setGraph] = useState<GraphStructure | null>(null);
  const [lifecycle, setLifecycle] = useState<RuntimeLifecycle>('initializing');
  const [loadError, setLoadError] = useState<{ kind: AgentErrorKind; message: string } | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const runtimeRef = useRef<AgentRuntime | null>(null);
  const fileCountRef = useRef(fileCount);
  fileCountRef.current = fileCount;

  const provider = settings.providers.find((item) => item.id === settings.activeProviderId) ?? settings.providers[0];
  const runtimeKey = JSON.stringify(settings.runtime);
  const retry = useCallback(() => setRetryNonce((value) => value + 1), []);

  useEffect(() => {
    if (!workspace || !session) {
      runtimeRef.current?.dispose();
      runtimeRef.current = null;
      setSnapshot(emptySnapshot(mode));
      setLifecycle('initializing');
      setLoadError(null);
      return;
    }
    // Generation token: a callback that arrives after this effect was cleaned
    // up (workspace/session/mode change) must never touch the live UI state.
    let cancelled = false;
    let runtime: AgentRuntime | null = null;
    setLifecycle('initializing');
    setLoadError(null);
    const saver = new IndexedDbCheckpointSaver((event) => {
      if (!cancelled) runtime?.onCheckpointEvent(event);
    });
    // The provider adapter is the only mode-dependent object. In Mock Mode the
    // factory is not given the provider profile at all, so no credential can
    // be read and no network client is created.
    const model = createChatModel(
      mode === 'mock'
        ? {
            mode: 'mock',
            mock: {
              locale,
              onSimulatedDelay: (durationMs) => {
                if (!cancelled) runtime?.noteSimulatedDelay(durationMs);
              },
              onResolution: (info) => {
                if (!cancelled) runtime?.setMockResolution(info);
              },
            },
          }
        : {
            mode: 'real',
            real: {
              baseUrl: provider?.baseUrl || 'http://127.0.0.1:9/v1',
              modelId: provider?.modelId || 'unconfigured',
              getApiKey: () => getProviderKey(provider?.id),
              tools: openAIToolSchemas(),
              temperature: 0.2,
              requestTimeoutMs: Math.min(120_000, settings.runtime.runTimeoutMs),
            },
          },
    );
    runtime = new AgentRuntime({
      mode,
      threadId: session.threadId,
      deps: {
        model,
        checkpointer: saver,
        toolContext: {
          workspace: createToolWorkspace(workspace.id),
          sessionId: session.id,
          workspaceId: workspace.id,
          allowlist: settings.runtime.allowlist,
          httpTimeoutMs: settings.runtime.toolTimeoutMs,
          maxHttpBytes: 200_000,
          maxReadBytes: 200_000,
          externalNetworkAllowed: mode !== 'mock',
        },
        options: {
          maxIterations: settings.runtime.maxIterations,
          toolTimeoutMs: settings.runtime.toolTimeoutMs,
          allowlist: settings.runtime.allowlist,
          autoApproveReads: settings.runtime.autoApproveReads,
          workspaceName: workspace.name,
          fileCount: fileCountRef.current,
          locale,
          limitMessage: translate(locale, 'errors.maxIterations'),
        },
      },
      callbacks: {
        onUpdate: (next) => {
          if (!cancelled) setSnapshot(next);
        },
      },
    });
    runtimeRef.current = runtime;
    void (async () => {
      try {
        await runtime!.loadState();
        if (cancelled) return;
        const structure = await runtime!.getGraphStructure();
        if (cancelled) return;
        const restored = runtime!.getSnapshot();
        setSnapshot(restored);
        setGraph(structure);
        if (restored.error?.kind === 'checkpoint_corrupt') {
          // Fail closed: a corrupt checkpoint is not a ready runtime.
          setLoadError(restored.error);
          setLifecycle('failed');
          return;
        }
        setLifecycle('ready');
      } catch (error) {
        const failure = toAgentError(error);
        if (cancelled) return;
        runtime!.markFailed(failure.kind, failure.message);
        setSnapshot(runtime!.getSnapshot());
        setLoadError({ kind: failure.kind, message: failure.message });
        setLifecycle('failed');
      }
    })();
    return () => {
      cancelled = true;
      // Switching mode, workspace or session must not leave the old graph
      // running against the old workspace in the background.
      runtime?.dispose();
      if (runtimeRef.current === runtime) runtimeRef.current = null;
    };
    // A run is never restarted by these dependencies mid-flight: the UI blocks
    // mode switches during a run and the settings dialog is modal.
  }, [workspace?.id, session?.id, session?.threadId, provider?.id, provider?.baseUrl, provider?.modelId, runtimeKey, locale, mode, retryNonce]);

  return {
    runtime: runtimeRef.current,
    snapshot,
    graph,
    ready: lifecycle === 'ready',
    lifecycle,
    loadError,
    retry,
  };
}
