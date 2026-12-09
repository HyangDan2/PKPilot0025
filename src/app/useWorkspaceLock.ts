import { useEffect, useState } from 'react';

export type LockState = 'held' | 'other' | 'unsupported';

/**
 * One writer per workspace. Web Locks is available in current Chromium,
 * Firefox and Safari; where it is missing the app stays usable but reports
 * that cross-tab protection is unavailable rather than pretending to hold a
 * lock.
 */
export function useWorkspaceLock(workspaceId: string | undefined): LockState {
  const [state, setState] = useState<LockState>('held');

  useEffect(() => {
    if (!workspaceId) return;
    const locks = (navigator as Navigator & { locks?: LockManager }).locks;
    if (!locks?.request) {
      setState('unsupported');
      return;
    }
    let release: (() => void) | null = null;
    let disposed = false;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    locks
      .request(`runa-workspace-${workspaceId}`, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
        if (!lock) {
          if (!disposed) setState('other');
          return;
        }
        if (!disposed) setState('held');
        await hold;
      })
      .catch(() => {
        if (!disposed) setState('unsupported');
      });
    return () => {
      disposed = true;
      release?.();
    };
  }, [workspaceId]);

  return state;
}
