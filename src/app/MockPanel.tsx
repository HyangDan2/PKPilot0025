import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import { Icon } from '../ui/Icons';
import {
  MOCK_SCENARIOS,
  scenarioPrompt,
  scenarioSummary,
  scenarioTitle,
  type MockScenario,
} from '../agent/mockScenarios';
import { MOCK_LIBRARY } from '../agent/mockScenarios';

/**
 * Mock control bar (WO-BNA-HF01 · FIX-01).
 *
 * The bar is laid out from the *chat column's* width (a CSS container query on
 * `.main-column`), not the viewport: dragging the sidebar changes it
 * immediately, and the same markup serves desktop, tablet and phone.
 *
 *   ≥ 720px  badge · scenario picker · summary · three actions
 *  480–719px summary hidden, secondary actions become icon buttons
 *   < 480px  picker on its own row, secondary actions move into an overflow menu
 */
function MockOverflowMenu({ onExport, onReset, busy }: { onExport: () => void; onReset: () => void; busy: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const moveFocus = (direction: 1 | -1) => {
    const items = Array.from(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
    if (!items.length) return;
    const index = items.findIndex((item) => item === document.activeElement);
    const next = items[(index + direction + items.length) % items.length];
    next?.focus();
  };

  return (
    <div className="mock-overflow" ref={root} data-testid="mock-overflow">
      <button
        ref={trigger}
        type="button"
        className="icon-btn icon-btn-sm"
        data-testid="mock-overflow-toggle"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('mode.moreActions')}
        title={t('mode.moreActions')}
        onClick={() => setOpen((value) => !value)}
        disabled={busy}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
            setTimeout(() => moveFocus(1), 0);
          }
        }}
      >
        <Icon name="more" size={14} />
      </button>
      {open ? (
        <div className="mock-overflow-menu" role="menu" data-testid="mock-overflow-menu">
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              onExport();
            }}
          >
            <Icon name="download" size={12} /> {t('mode.export')}
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              onReset();
            }}
          >
            <Icon name="refresh" size={12} /> {t('mode.reset')}
          </button>
        </div>
      ) : null}
    </div>
  );
}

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
        <span className="badge badge-accent mock-badge"><Icon name="sparkle" size={12} /> <span className="mock-badge-text">{t('mode.badgeMock')}</span></span>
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
            title={scenarioTitle(active, locale)}
          >
            {MOCK_SCENARIOS.map((scenario) => (
              <option key={scenario.id} value={scenario.id}>
                {scenario.id} · {scenarioTitle(scenario, locale)}
              </option>
            ))}
          </select>
          <Icon name="chevronDown" size={12} />
        </label>
        <span className="mock-summary" title={scenarioSummary(active, locale)}>
          {scenarioSummary(active, locale)}
        </span>
      </div>
      <div className="mock-bar-actions">
        <button type="button" className="btn btn-sm mock-action-primary" data-testid="use-sample-prompt" onClick={onUsePrompt} disabled={busy} title={t('mode.samplePrompt')}>
          <Icon name="chat" size={12} /> <span className="mock-action-label">{t('mode.samplePrompt')}</span>
        </button>
        <button type="button" className="btn btn-sm btn-ghost mock-action-secondary" data-testid="export-demo" onClick={onExport} title={t('mode.export')}>
          <Icon name="download" size={12} /> <span className="mock-action-label">{t('mode.export')}</span>
        </button>
        <button type="button" className="btn btn-sm btn-ghost mock-action-secondary" data-testid="reset-demo" onClick={onReset} disabled={busy} title={t('mode.reset')}>
          <Icon name="refresh" size={12} /> <span className="mock-action-label">{t('mode.reset')}</span>
        </button>
        <MockOverflowMenu onExport={onExport} onReset={onReset} busy={busy} />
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
        <strong>{t('mode.bannerTitle')}</strong> {t('mode.bannerBody')}
      </span>
      {running ? <span className="mock-running">{t('chat.streaming')}</span> : null}
    </div>
  );
}

export function scenarioPromptFor(scenario: MockScenario, locale: 'en' | 'ko' | 'ja'): string {
  return scenarioPrompt(scenario, locale);
}
