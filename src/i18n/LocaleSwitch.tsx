import { LOCALES, LOCALE_SHORT, LOCALE_LABELS, type Locale } from '../i18n';
import { useI18n } from '../i18n/I18nProvider';

/**
 * KO / EN / JA switcher used on every route. It writes the shared
 * `hd2-locale` key and the `?lang=` parameter, so the choice survives a
 * reload and can be linked directly.
 */
export function LocaleSwitch({ className = '' }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();

  return (
    <div
      className={`locale-switch ${className}`.trim()}
      role="group"
      aria-label={t('locale.switch')}
      data-testid="locale-switch"
    >
      {LOCALES.map((item: Locale) => (
        <button
          key={item}
          type="button"
          className={item === locale ? 'is-active' : ''}
          aria-pressed={item === locale}
          aria-label={LOCALE_LABELS[item]}
          title={LOCALE_LABELS[item]}
          data-locale={item}
          onClick={() => setLocale(item)}
        >
          {LOCALE_SHORT[item]}
        </button>
      ))}
    </div>
  );
}
