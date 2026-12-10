import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  formatDate,
  formatNumber,
  formatTime,
  persistLocale,
  resolveLocale,
  translate,
  type Locale,
} from './index';

type I18nValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  n: (value: number, digits?: number) => string;
  time: (value: string | number | Date) => string;
  date: (value: string | number | Date) => string;
};

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({
  initialLocale,
  onChange,
  children,
}: {
  /** Used when neither ?lang= nor the shared stored locale is present. */
  initialLocale?: Locale;
  onChange?: (locale: Locale) => void;
  children: ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(() => resolveLocale(initialLocale));

  const setLocale = useCallback(
    (next: Locale) => {
      persistLocale(next);
      setLocaleState(next);
      onChange?.(next);
    },
    [onChange],
  );

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo<I18nValue>(
    () => ({
      locale,
      setLocale,
      t: (key, vars) => translate(locale, key, vars),
      n: (amount, digits = 0) => formatNumber(locale, amount, digits),
      time: (input) => formatTime(locale, input),
      date: (input) => formatDate(locale, input),
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
