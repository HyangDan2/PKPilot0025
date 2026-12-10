import { useEffect, useState } from 'react';
import { THEME_EVENT, currentTheme, toggleTheme, wireThemeSync, type Theme } from './theme';

export function useTheme(): { theme: Theme; isDark: boolean; toggle: () => void } {
  const [theme, setThemeState] = useState<Theme>(() => currentTheme());

  useEffect(() => {
    wireThemeSync();
    const sync = () => setThemeState(currentTheme());
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{ theme?: Theme }>).detail;
      if (detail?.theme) setThemeState(detail.theme);
    };
    window.addEventListener(THEME_EVENT, onChange);
    window.addEventListener('storage', sync);
    sync();
    return () => {
      window.removeEventListener(THEME_EVENT, onChange);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return { theme, isDark: theme === 'dark', toggle: () => toggleTheme() };
}
