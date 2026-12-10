import { useI18n } from '../i18n/I18nProvider';
import { useTheme } from './useTheme';

/**
 * HD2Lab v3 official slide switch (sun left, moon right, one thumb).
 *
 * Markup and class names match public/assets/hd2lab/hd2-theme.css, so the
 * switch looks and behaves exactly like the one on the other HD2Lab routes.
 */
export function ThemeSwitch({ className = '' }: { className?: string }) {
  const { isDark, toggle } = useTheme();
  const { t } = useI18n();
  const label = isDark ? t('theme.switchToLight') : t('theme.switchToDark');

  return (
    <button
      type="button"
      className={`hd2-theme-toggle hd2-theme-toggle--slide ${className}`.trim()}
      role="switch"
      aria-checked={isDark}
      aria-label={t('theme.darkMode')}
      title={label}
      onClick={toggle}
    >
      <span className="hd2-theme-thumb" aria-hidden="true" />
      <svg className="hd2-theme-ic" data-icon="sun" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="4.1" />
        <path d="M12 2.7v2.3M12 19v2.3M2.7 12h2.3M19 12h2.3M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4L17 7M7 17l-1.6 1.6" />
      </svg>
      <svg className="hd2-theme-ic" data-icon="moon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M20.4 14.4A8.6 8.6 0 0 1 9.6 3.6a8.6 8.6 0 1 0 10.8 10.8z" />
      </svg>
    </button>
  );
}
