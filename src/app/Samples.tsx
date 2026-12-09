import { useState } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import { Modal } from '../ui/Modal';
import { Icon } from '../ui/Icons';
import { SAMPLES, type SampleDefinition } from './samples';

export function SamplesDialog({
  open,
  onClose,
  onOpenSample,
}: {
  open: boolean;
  onClose: () => void;
  onOpenSample: (sample: SampleDefinition) => void;
}) {
  const { t, locale } = useI18n();
  const [expanded, setExpanded] = useState<string | null>(null);

  return (
    <Modal open={open} onClose={onClose} title={t('samples.title')} size="lg" closeLabel={t('common.close')}>
      <p className="field-hint">{t('tutorial.workspaceNote')}</p>
      <ul className="sample-list">
        {SAMPLES.map((sample) => {
          const isOpen = expanded === sample.id;
          return (
            <li key={sample.id} className="sample-card">
              <button type="button" className="sample-head" onClick={() => setExpanded(isOpen ? null : sample.id)} aria-expanded={isOpen}>
                <span className="sample-number">{String(SAMPLES.indexOf(sample) + 1).padStart(2, '0')}</span>
                <span className="sample-text">
                  <strong>{t(sample.titleKey)}</strong>
                  <span>{t(sample.bodyKey)}</span>
                </span>
                <span className="sample-badges">
                  <span className={`badge ${sample.deterministic ? 'badge-ok' : ''}`}>{sample.deterministic ? t('samples.deterministic') : t('samples.requiresProvider')}</span>
                  <Icon name={isOpen ? 'chevronDown' : 'chevronRight'} size={14} />
                </span>
              </button>
              {isOpen ? (
                <div className="sample-detail">
                  <dl className="kv">
                    <dt>{t('samples.category')}</dt><dd>{sample.category}</dd>
                    <dt>{t('samples.requiredTool')}</dt><dd className="mono">{sample.requiredTool}</dd>
                    <dt>{t('samples.expected')}</dt><dd>{sample.expected}</dd>
                    <dt>{t('samples.validation')}</dt><dd>{sample.validation}</dd>
                    <dt>{t('samples.guide')}</dt><dd>{sample.guide}</dd>
                  </dl>
                  <div className="sample-prompt">
                    <span className="field-label">{t('samples.prompt')}</span>
                    <p>{sample.prompts[locale]}</p>
                  </div>
                  <button type="button" className="btn btn-primary" onClick={() => onOpenSample(sample)}>
                    <Icon name="play" size={14} /> {t('samples.open')}
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
