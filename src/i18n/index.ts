import en from './en.json';
import ko from './ko.json';
import ja from './ja.json';

export type Locale = 'en' | 'ko' | 'ja';
export const LOCALES: Locale[] = ['en', 'ko', 'ja'];
export const LOCALE_LABELS: Record<Locale, string> = { en: 'English', ko: '한국어', ja: '日本語' };
export const LOCALE_SHORT: Record<Locale, string> = { en: 'EN', ko: 'KO', ja: 'JA' };

/** Shared across every HD2Lab route so the choice survives navigation. */
export const LOCALE_KEY = 'hd2-locale';

export const dictionaries: Record<Locale, unknown> = { en, ko, ja };

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'ko' || value === 'ja';
}

export function detectLocale(): Locale {
  if (typeof navigator === 'undefined') return 'en';
  const langs = [navigator.language, ...(navigator.languages ?? [])].filter(Boolean);
  for (const lang of langs) {
    const base = lang.toLowerCase().split('-')[0];
    if (base === 'ko') return 'ko';
    if (base === 'ja') return 'ja';
    if (base === 'en') return 'en';
  }
  return 'en';
}

/** `?lang=ko` (also `?locale=ko`) wins over anything stored. */
export function localeFromSearch(search: string): Locale | null {
  try {
    const params = new URLSearchParams(search);
    const raw = (params.get('lang') ?? params.get('locale') ?? '').toLowerCase();
    if (raw.startsWith('ko')) return 'ko';
    if (raw.startsWith('ja')) return 'ja';
    if (raw.startsWith('en')) return 'en';
    return null;
  } catch {
    return null;
  }
}

export function readStoredLocale(): Locale | null {
  try {
    const value = window.localStorage.getItem(LOCALE_KEY);
    return isLocale(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Priority: ?lang= → localStorage['hd2-locale'] → the caller's fallback →
 * the browser's language.
 */
export function resolveLocale(fallback?: Locale): Locale {
  if (typeof window === 'undefined') return fallback ?? 'en';
  return (
    localeFromSearch(window.location.search) ??
    readStoredLocale() ??
    fallback ??
    detectLocale()
  );
}

export function persistLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(LOCALE_KEY, locale);
  } catch {
    /* storage disabled: the URL parameter still carries the choice */
  }
  // Keep the choice in the address bar so a reload or a shared link keeps it,
  // without touching other parameters such as ?mode=mock.
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get('lang') !== locale) {
      url.searchParams.set('lang', locale);
      window.history.replaceState(window.history.state, '', url.toString());
    }
  } catch {
    /* no history API: storage is enough */
  }
}

function lookup(dict: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, part) => {
    if (acc && typeof acc === 'object' && part in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[part];
    }
    return undefined;
  }, dict);
}

export function translate(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  let value = lookup(dictionaries[locale], key);
  if (typeof value !== 'string') value = lookup(dictionaries.en, key);
  if (typeof value !== 'string') return key;
  if (!vars) return value;
  return value.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

export function formatNumber(locale: Locale, value: number, digits = 0): string {
  try {
    return new Intl.NumberFormat(locale === 'ko' ? 'ko-KR' : locale === 'ja' ? 'ja-JP' : 'en-US', {
      maximumFractionDigits: digits,
      minimumFractionDigits: digits,
    }).format(value);
  } catch {
    return String(value);
  }
}

export function formatTime(locale: Locale, iso: string | number | Date): string {
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(locale === 'ko' ? 'ko-KR' : locale === 'ja' ? 'ja-JP' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString().slice(11, 19);
  }
}

export function formatDate(locale: Locale, iso: string | number | Date): string {
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(locale === 'ko' ? 'ko-KR' : locale === 'ja' ? 'ja-JP' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}
