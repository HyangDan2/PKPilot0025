/**
 * Execution mode is the single switch between a real provider and the
 * simulated provider used by the demo.
 *
 * It is deliberately a provider-level concept: the graph, the state schema,
 * the tool registry, the checkpointer and the runtime inspector are the same
 * objects in both modes. Nothing below the model adapter branches on mode.
 */
export type ExecutionMode = 'real' | 'mock';

export const DEFAULT_EXECUTION_MODE: ExecutionMode = 'real';

export const MOCK_MODE_BANNER = 'MOCK MODE — Simulated model, real runtime.';

/** Every demo workspace id starts with this prefix. */
export const DEMO_ID_PREFIX = 'demo_';
/** Every demo conversation thread starts with this prefix (checkpoint isolation). */
export const DEMO_THREAD_PREFIX = 'demo_thread_';

export function isExecutionMode(value: unknown): value is ExecutionMode {
  return value === 'real' || value === 'mock';
}

/**
 * `?mode=mock` (or `?mode=real`) is how the landing page's demo CTA reaches
 * the application. Unknown values are ignored so a stray query string can
 * never silently switch the runtime.
 */
export function modeFromSearch(search: string): ExecutionMode | null {
  try {
    const value = new URLSearchParams(search).get('mode');
    return isExecutionMode(value) ? value : null;
  } catch {
    return null;
  }
}

export function isDemoId(id: string | undefined | null): boolean {
  return typeof id === 'string' && id.startsWith(DEMO_ID_PREFIX);
}

export function isDemoThreadId(threadId: string | undefined | null): boolean {
  return typeof threadId === 'string' && threadId.startsWith(DEMO_THREAD_PREFIX);
}

export function demoThreadId(suffix: string): string {
  return `${DEMO_THREAD_PREFIX}${suffix}`;
}
