import { useI18n } from '../i18n/I18nProvider';
import { Icon } from '../ui/Icons';
import {
  MOCK_SCENARIOS,
  scenarioPrompt,
  scenarioTitle,
  type MockScenario,
} from '../agent/mockScenarios';
import { MOCK_LIBRARY } from '../agent/mockScenarios';

export function MockBar({
  scenarioId,
  onSelectScenario,
  onUsePrompt,
  onReset,
  onExport,
  busy,
}: {
  scenarioId?: string;
  onSelectScenario: (scenario: MockScenario) => void;
  onUsePrompt: () => void;
  onReset: () => void;
  onExport: () => void;
  busy: boolean;
}) {
  const { t, locale } = useI18n();
  const active = MOCK_SCENARIOS.find((scenario) => scenario.id === scenarioId) ?? MOCK_SCENARIOS.find((scenario) => scenario.id === 'M01') ?? MOCK_SCENARIOS[0];
  return (
    <div className="mock-bar" data-testid="mock-bar">
      <div className="mock-bar-main">
        <span className="badge badge-accent mock-badge"><Icon name="sparkle" size={12} /> {t('mode.badgeMock')}</span>
        <label className="mock-select">
          <span className="sr-only">{t('mode.scenario')}</span>
          <select
            data-testid="scenario-select"
            value={active.id}
            onChange={(event) => {
              const next = MOCK_SCENARIOS.find((scenario) => scenario.id === event.target.value);
              if (next) onSelectScenario(next);
            }}
            disabled={busy}
            aria-label={t('mode.scenario')}
          >
            {MOCK_SCENARIOS.map((scenario) => (
              <option key={scenario.id} value={scenario.id}>
                {scenario.id} · {scenarioTitle(scenario, locale)}
              </option>
            ))}
          </select>
          <Icon name="chevronDown" size={12} />
        </label>
        <span className="mock-summary" title={active.summary}>
          {active.summary}
        </span>
      </div>
      <div className="mock-bar-actions">
        <button type="button" className="btn btn-sm" data-testid="use-sample-prompt" onClick={onUsePrompt} disabled={busy}>
          <Icon name="chat" size={12} /> {t('mode.samplePrompt')}
        </button>
        <button type="button" className="btn btn-sm btn-ghost" data-testid="export-demo" onClick={onExport}>
          <Icon name="download" size={12} /> {t('mode.export')}
        </button>
        <button type="button" className="btn btn-sm btn-ghost" data-testid="reset-demo" onClick={onReset} disabled={busy}>
          <Icon name="refresh" size={12} /> {t('mode.reset')}
        </button>
      </div>
    </div>
  );
}

export function MockBanner({ running }: { running: boolean }) {
  const { t } = useI18n();
  return (
    <div className="banner banner-mock" role="status" data-testid="mock-banner">
      <Icon name="sparkle" size={15} />
      <span>
        <strong>{MOCK_LIBRARY.banner}</strong> {t('mode.bannerBody')}
      </span>
      {running ? <span className="mock-running">{t('chat.streaming')}</span> : null}
    </div>
  );
}

export function scenarioPromptFor(scenario: MockScenario, locale: 'en' | 'ko' | 'ja'): string {
  return scenarioPrompt(scenario, locale);
}
