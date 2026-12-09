import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import { Icon } from '../ui/Icons';

type TourStep = { titleKey: string; bodyKey: string; target?: string; placement?: 'right' | 'left' | 'bottom' | 'center' };

const STEPS: TourStep[] = [
  { titleKey: 'tutorial.step1Title', bodyKey: 'tutorial.step1Body', target: '[data-tour="sidebar"]', placement: 'right' },
  { titleKey: 'tutorial.step2Title', bodyKey: 'tutorial.step2Body', target: '[data-tour="chat"]', placement: 'center' },
  { titleKey: 'tutorial.step3Title', bodyKey: 'tutorial.step3Body', target: '[data-tour="inspector"]', placement: 'left' },
  { titleKey: 'tutorial.step4Title', bodyKey: 'tutorial.step4Body', placement: 'center' },
  { titleKey: 'tutorial.step5Title', bodyKey: 'tutorial.step5Body', target: '[data-tour="samples"]', placement: 'right' },
  { titleKey: 'tutorial.step6Title', bodyKey: 'tutorial.step6Body', target: '[data-tour="composer"]', placement: 'center' },
  { titleKey: 'tutorial.step7Title', bodyKey: 'tutorial.step7Body', target: '[data-tour="settings"]', placement: 'bottom' },
];

export function Tutorial({ open, onClose }: { open: boolean; onClose: (finished: boolean) => void }) {
  const { t } = useI18n();
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const highlighted = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const config = STEPS[step];
    highlighted.current?.classList.remove('tour-target');
    if (!config.target) {
      setRect(null);
      return;
    }
    const element = document.querySelector<HTMLElement>(config.target);
    if (!element) {
      setRect(null);
      return;
    }
    element.classList.add('tour-target');
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    setRect(element.getBoundingClientRect());
    highlighted.current = element;
    return () => {
      element.classList.remove('tour-target');
    };
  }, [open, step]);

  useEffect(() => {
    if (open) return;
    highlighted.current?.classList.remove('tour-target');
    highlighted.current = null;
  }, [open]);

  if (!open) return null;
  const config = STEPS[step];
  const position = (() => {
    if (!rect || config.placement === 'center' || window.innerWidth < 900) {
      return { left: Math.max(12, (window.innerWidth - 360) / 2), top: Math.max(80, window.innerHeight - 300) };
    }
    if (config.placement === 'right') return { left: Math.min(window.innerWidth - 372, rect.right + 12), top: Math.max(64, rect.top + 8) };
    if (config.placement === 'left') return { left: Math.max(12, rect.left - 360), top: Math.max(64, rect.top + 8) };
    return { left: Math.max(12, rect.left), top: Math.min(window.innerHeight - 260, rect.bottom + 12) };
  })();

  return (
    <div className="tour-layer" role="dialog" aria-modal="false" aria-label={t('tutorial.title')}>
      <div className="tour-card" style={{ left: position.left, top: position.top }}>
        <div className="tour-head">
          <span className="eyebrow">{t('tutorial.progress', { current: step + 1, total: STEPS.length })}</span>
          <button type="button" className="icon-btn icon-btn-sm" onClick={() => onClose(false)} aria-label={t('tutorial.exit')}>
            <Icon name="close" size={14} />
          </button>
        </div>
        <h3>{t(config.titleKey)}</h3>
        <p>{t(config.bodyKey)}</p>
        <div className="tour-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onClose(false)}>
            {t('tutorial.skip')}
          </button>
          <span className="tour-spacer" />
          <button type="button" className="btn btn-sm" onClick={() => setStep((value) => Math.max(0, value - 1))} disabled={step === 0}>
            {t('tutorial.previous')}
          </button>
          {step < STEPS.length - 1 ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setStep((value) => value + 1)}>
              {t('tutorial.next')}
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onClose(true)}>
              {t('common.finish')}
            </button>
          )}
        </div>
        <div className="tour-progress" aria-hidden="true">
          {STEPS.map((_, index) => (
            <span key={index} className={index <= step ? 'is-done' : ''} />
          ))}
        </div>
      </div>
    </div>
  );
}
