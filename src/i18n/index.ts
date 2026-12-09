import en from './en.json';
import ko from './ko.json';
import ja from './ja.json';

export type Locale = 'en' | 'ko' | 'ja';
export const LOCALES: Locale[] = ['en', 'ko', 'ja'];
export const LOCALE_LABELS: Record<Locale, string> = { en: 'English', ko: '한국어', ja: '日本語' };

export const dictionaries: Record<Locale, unknown> = { en, ko, ja };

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
