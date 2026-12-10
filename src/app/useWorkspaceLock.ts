import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/**
 * Workspace lock lifecycle (WO-BNA-HF01 · FIX-07).
 *
 * One writer per workspace, enforced with the Web Locks API. The previous
 * implementation asked for the lock with `ifAvailable: true` exactly once and
 * mapped "no lock" to a permanent read-only state: a single failed attempt
 * (a second tab, or the same tab re-acquiring before its own release landed)
 * locked the tab out until a reload. It also assumed `held` before the lock
 * was actually acquired, so a write could slip through the window.
 *
 * This hook models the whole lifecycle instead:
 *
 *   ACQUIRING ─▶ HELD ─▶ (workspace/mode change) ─▶ RELEASED ─▶ ACQUIRING…
 *       │           │
 *       │           └─▶ (runtime still running) ─▶ keep HELD, release after it stops
 *       └─▶ CONTENDED ─▶ (holder releases) ─▶ REACQUIRING ─▶ HELD
 *   UNSUPPORTED (no Web Locks) · ERROR (request rejected)
 *
 * A contended tab keeps its request queued, so ownership transfers to it as
 * soon as the other tab releases — no reload, no polling, no theft.
 */
export type LockState = 'acquiring' | 'held' | 'contended' | 'reacquiring' | 'unsupported' | 'released' | 'error';

export type LockEvent = { at: number; state: LockState; note?: string };

export type WorkspaceLock = {
  state: LockState;
  /** Writes are allowed only while this tab owns the workspace (or the browser has no Web Locks). */
  canWrite: boolean;
  /** True when cross-tab protection is unavailable — writes are allowed but unprotected. */
  unprotected: boolean;
  lockName?: string;
  events: LockEvent[];
  retry: () => void;
};

/** How often a queued request re-checks whether someone else holds the lock. */
const CONTENTION_POLL_MS = 250;

export function useWorkspaceLock(
  workspaceId: string | undefined,
  options: { beforeRelease?: () => Promise<void> } = {},
): WorkspaceLock {
  const [state, setState] = useState<LockState>('acquiring');
  const [events, setEvents] = useState<LockEvent[]>([]);
  const [nonce, setNonce] = useState(0);
  const generationRef = useRef(0);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const note = useCallback((next: LockState, detail?: string) => {
    setState(next);
    setEvents((current) => [...current.slice(-11), { at: Date.now(), state: next, ...(detail ? { note: detail } : {}) }]);
  }, []);

  useEffect(() => {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    const fresh = () => generationRef.current === generation;

    if (!workspaceId) {
      note('released');
      return () => undefined;
    }
    const locks = (navigator as Navigator & { locks?: LockManager }).locks;
    if (!locks?.request) {
      note('unsupported', 'navigator.locks is not available');
      return () => undefined;
    }
    const name = `runa-workspace-${workspaceId}`;
    const controller = new AbortController();
    let release: (() => void) | null = null;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    let acquired = false;
    let assessment: ReturnType<typeof setInterval> | null = null;

    note('acquiring', name);
    /**
     * A request that is merely slow to start must not be mistaken for
     * contention (a slow service-worker / first paint used to flip a healthy
     * tab to read-only for good). Contention means the browser reports the lock
     * as *held* by someone else while our request is still queued.
     */
    const assess = () => {
      void (async () => {
        if (!fresh() || acquired) return;
        try {
          const snapshot = await locks.query();
          if (!fresh() || acquired) return;
          if ((snapshot.held ?? []).some((lock) => lock.name === name)) {
            note('contended', 'another tab holds the workspace; waiting for it to release');
          }
        } catch {
          /* query() is a diagnostic; a failure must not change ownership */
        }
      })();
    };
    assessment = setInterval(assess, CONTENTION_POLL_MS);
    setTimeout(assess, 150);

    locks
      .request(name, { mode: 'exclusive', signal: controller.signal }, async () => {
        if (!fresh()) return;
        acquired = true;
        if (assessment) clearInterval(assessment);
        note('held', name);
        await hold;
      })
      .catch((error: unknown) => {
        if (!fresh()) return;
        if ((error as { name?: string })?.name === 'AbortError') return;
        note('error', (error as Error)?.message ?? 'lock request failed');
      });

    return () => {
      if (assessment) clearInterval(assessment);
      // Stop accepting callbacks from this generation before releasing, so a
      // late holder callback cannot flip the next workspace's state.
      generationRef.current += 1;
      const finish = () => {
        controller.abort();
        release?.();
      };
      const barrier = optionsRef.current.beforeRelease;
      if (barrier) {
        // Runtime teardown first, lock release second: another tab must not be
        // able to write into this workspace while our run is still unwinding.
        void Promise.resolve()
          .then(() => barrier())
          .catch(() => undefined)
          .finally(finish);
      } else {
        finish();
      }
    };
  }, [workspaceId, nonce, note]);

  const retry = useCallback(() => setNonce((value) => value + 1), []);

  return useMemo(
    () => ({
      state,
      canWrite: state === 'held' || state === 'unsupported',
      unprotected: state === 'unsupported',
      lockName: workspaceId ? `runa-workspace-${workspaceId}` : undefined,
      events,
      retry,
    }),
    [state, events, retry, workspaceId],
  );
}
