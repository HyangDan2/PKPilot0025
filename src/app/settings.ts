import type { CapabilityResult } from '../agent/provider';
import { registerSecret, forgetSecret } from '../agent/redact';
import { DEFAULT_EXECUTION_MODE, isExecutionMode, type ExecutionMode } from '../agent/executionMode';
import type { Locale } from '../i18n';
import { applyTheme as sharedApplyTheme, readStoredTheme } from '../theme/theme';

export type ThemeMode = 'dark' | 'light' | 'system';

export type ProviderProfile = {
  id: string;
  name: string;
  baseUrl: string;
  modelId: string;
  models: string[];
  lastConnection?: { status: 'ok' | 'failed'; latencyMs?: number; at: number; error?: string; modelCount?: number };
  capability?: CapabilityResult;
  createdAt: number;
};

export type RuntimeSettings = {
  maxIterations: number;
  runTimeoutMs: number;
  toolTimeoutMs: number;
  autoApproveReads: boolean;
  allowlist: string[];
};

export type UiSettings = {
  sidebarCollapsed: boolean;
  inspectorCollapsed: boolean;
  sidebarWidth: number;
  inspectorWidth: number;
};

export type AppSettings = {
  version: 1;
  theme: ThemeMode;
  locale: Locale;
  onboardingDone: boolean;
  tutorialDone: boolean;
  /** Real provider or the simulated demo runtime. Provider config is kept when switching. */
  mode: ExecutionMode;
  activeWorkspaceId?: string;
  activeSessionId?: string;
  demoWorkspaceId?: string;
  demoSessionId?: string;
  providers: ProviderProfile[];
  activeProviderId?: string;
  runtime: RuntimeSettings;
  ui: UiSettings;
};

const STORAGE_KEY = 'runa.settings.v1';

export const DEFAULT_RUNTIME: RuntimeSettings = {
  maxIterations: 6,
  runTimeoutMs: 180_000,
  toolTimeoutMs: 20_000,
  autoApproveReads: true,
  allowlist: [],
};

export const DEFAULT_SETTINGS: AppSettings = {
  version: 1,
  theme: 'light',
  locale: 'en',
  onboardingDone: false,
  tutorialDone: false,
  mode: DEFAULT_EXECUTION_MODE,
  providers: [],
  runtime: DEFAULT_RUNTIME,
  ui: { sidebarCollapsed: false, inspectorCollapsed: false, sidebarWidth: 272, inspectorWidth: 372 },
};

/**
 * API keys live in this module-level map only. Nothing here is serialised.
 * A page reload therefore starts with no key, which the UI surfaces as
 * "API key required" instead of silently failing.
 */
const keys = new Map<string, string>();

export function setProviderKey(providerId: string, key: string): void {
  if (!key.trim()) {
    forgetSecret(keys.get(providerId));
    keys.delete(providerId);
    return;
  }
  forgetSecret(keys.get(providerId));
  keys.set(providerId, key.trim());
  registerSecret(key);
}

export function getProviderKey(providerId: string | undefined): string | undefined {
  if (!providerId) return undefined;
  return keys.get(providerId);
}

export function hasProviderKey(providerId: string | undefined): boolean {
  return Boolean(getProviderKey(providerId));
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const shared = readStoredTheme();
    if (!raw) {
      const defaults = structuredClone(DEFAULT_SETTINGS);
      // A theme chosen on another HD2Lab route seeds a fresh app install.
      if (shared) defaults.theme = shared;
      return defaults;
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const merged = {
      ...structuredClone(DEFAULT_SETTINGS),
      ...parsed,
      mode: isExecutionMode(parsed.mode) ? parsed.mode : DEFAULT_EXECUTION_MODE,
      runtime: { ...DEFAULT_RUNTIME, ...(parsed.runtime ?? {}) },
      ui: { ...DEFAULT_SETTINGS.ui, ...(parsed.ui ?? {}) },
      providers: parsed.providers ?? [],
    };
    // The shared HD2Lab key is authoritative, so a theme chosen on the landing
    // page, the docs or another tab carries into the app. An explicit "system"
    // choice stays "system" and keeps following the OS.
    if (shared && parsed.theme !== 'system') merged.theme = shared;
    return merged;
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    const { providers, ...rest } = settings;
    // Provider profiles contain no secret material; keys never reach storage.
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...rest, providers }));
  } catch {
    /* Storage can be unavailable; settings then last only for this tab. */
  }
}

export function applyTheme(theme: ThemeMode): void {
  // One source of truth for every route: resolve the app's preference to
  // light/dark and write the shared HD2Lab key + attribute.
  const resolved =
    theme === 'system'
      ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : theme;
  sharedApplyTheme(resolved, { persist: true });
}

export function newProviderId(): string {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function readinessOf(settings: AppSettings): {
  state: 'notConfigured' | 'needsKey' | 'unverified' | 'ready' | 'failed';
  provider?: ProviderProfile;
} {
  const provider = settings.providers.find((item) => item.id === settings.activeProviderId) ?? settings.providers[0];
  if (!provider || !provider.baseUrl || !provider.modelId) return { state: 'notConfigured' };
  if (!hasProviderKey(provider.id)) return { state: 'needsKey', provider };
  const capability = provider.capability;
  if (!capability) return { state: 'unverified', provider };
  if (capability.toolCalling === 'unsupported') return { state: 'failed', provider };
  if (capability.toolCalling === 'supported') return { state: 'ready', provider };
  return { state: 'unverified', provider };
}
