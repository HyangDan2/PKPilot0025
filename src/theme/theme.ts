/*
 * HD2Lab shared theme runtime — one key, one attribute, every route.
 *
 * This is the same contract as the vanilla `hd2-theme.js` shipped with
 * Research Hub / Web-HQ v3, re-implemented for a React app so the header
 * switch and the router share a single source of truth:
 *
 *   localStorage['hd2-theme'] = 'light' | 'dark'   (default 'light')
 *   <html data-theme="light|dark">
 *   window event 'hd2-theme-change' { detail: { theme } }
 *   window.HD2Theme.get() / .set() / .toggle()
 *
 * The inline script in every HTML entry applies the stored value before the
 * first paint, so the page never flashes the opposite theme.
 */

export type Theme = 'light' | 'dark';

export const THEME_KEY = 'hd2-theme';
export const THEME_EVENT = 'hd2-theme-change';

const META_DARK = '#0B1020';
const META_LIGHT = '#FAFAFD';

/** Settings store used by the application (kept for backward compatibility). */
const SETTINGS_KEY = 'runa.settings.v1';

function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

function systemTheme(): Theme {
  try {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function readStoredTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    return isTheme(value) ? value : null;
  } catch {
    return null;
  }
}

/** The app's own preference, used once to seed the shared key. */
function readSettingsTheme(): Theme | 'system' | null {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { theme?: unknown };
    if (parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system') return parsed.theme;
    return null;
  } catch {
    return null;
  }
}

/**
 * Priority: shared key → the app's saved preference → OS preference → light.
 * `data-theme` may already hold the value the inline script resolved, which is
 * the same answer, so it is only consulted as a last resort.
 */
export function resolveInitialTheme(): Theme {
  const stored = readStoredTheme();
  if (stored) return stored;

  const fromSettings = readSettingsTheme();
  if (fromSettings === 'light' || fromSettings === 'dark') return fromSettings;
  if (fromSettings === 'system') return systemTheme();

  const root = typeof document !== 'undefined' ? document.documentElement.getAttribute('data-theme') : null;
  if (isTheme(root)) return root;

  return systemTheme();
}

export function currentTheme(): Theme {
  const attr = document.documentElement.getAttribute('data-theme');
  return attr === 'dark' ? 'dark' : 'light';
}

function paintMeta(theme: Theme): void {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? META_DARK : META_LIGHT);
}

export function applyTheme(theme: Theme, options: { persist?: boolean; notify?: boolean } = {}): Theme {
  const next: Theme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  paintMeta(next);

  if (options.persist !== false) {
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      /* private mode: the theme still applies to this page */
    }
  }

  if (options.notify !== false) {
    window.dispatchEvent(new CustomEvent<{ theme: Theme }>(THEME_EVENT, { detail: { theme: next } }));
  }
  return next;
}

export function setTheme(theme: Theme): Theme {
  return applyTheme(theme, { persist: true });
}

export function toggleTheme(): Theme {
  return applyTheme(currentTheme() === 'dark' ? 'light' : 'dark', { persist: true });
}

/** Cross-tab (and cross-route) synchronisation. Idempotent. */
let wired = false;
export function wireThemeSync(): void {
  if (wired || typeof window === 'undefined') return;
  wired = true;

  window.addEventListener('storage', (event) => {
    if (event.key !== THEME_KEY) return;
    if (!isTheme(event.newValue) || event.newValue === currentTheme()) return;
    applyTheme(event.newValue, { persist: false });
  });

  // A `system` preference has to follow the OS while the page is open.
  try {
    window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change', () => {
      const fromSettings = readSettingsTheme();
      if (fromSettings !== 'system') return;
      applyTheme(systemTheme(), { persist: false });
    });
  } catch {
    /* older engines: the inline script still resolves it on the next load */
  }

  // The official shared script exposes this object; keep the same surface so a
  // page that ships hd2-theme.js and this app behaves identically.
  (window as unknown as { HD2Theme?: unknown }).HD2Theme = {
    key: THEME_KEY,
    get: currentTheme,
    set: (theme: Theme, options?: { persist?: boolean }) => applyTheme(theme, options),
    toggle: toggleTheme,
  };
}
