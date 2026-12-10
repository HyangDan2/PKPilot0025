import { useState } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import { Modal } from '../ui/Modal';
import { Icon } from '../ui/Icons';
import { ProviderSettings } from './Settings';
import type { AppSettings } from './settings';

const STEPS = 6;

export function Onboarding({
  open,
  onClose,
  settings,
  onUpdate,
  onProviderKey,
  onUseSample,
  onStartDemo,
  onFinish,
}: {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  onUpdate: (values: Partial<AppSettings>) => void;
  onProviderKey: (providerId: string, key: string) => void;
  onUseSample: () => void;
  onStartDemo: () => void;
  onFinish: () => void;
}) {
  const { t } = useI18n();
  const [step, setStep] = useState(1);
  const provider = settings.providers.find((item) => item.id === settings.activeProviderId) ?? settings.providers[0];
  const readiness = provider?.capability?.toolCalling ?? 'unknown';

  const title = [
    t('onboarding.welcomeTitle'),
    t('onboarding.providerTitle'),
    t('onboarding.connectionTitle'),
    t('onboarding.capabilityTitle'),
    t('onboarding.workspaceTitle'),
    t('onboarding.firstRunTitle'),
  ][step - 1];
  const body = [
    t('onboarding.welcomeBody'),
    t('onboarding.providerBody'),
    t('onboarding.connectionBody'),
    t('onboarding.capabilityBody'),
    t('onboarding.workspaceBody'),
    t('onboarding.firstRunBody'),
  ][step - 1];

  const finish = () => {
    onFinish();
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('onboarding.title')}
      size="md"
      closeLabel={t('onboarding.skip')}
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('onboarding.skip')}
          </button>
          <span className="modal-progress">{t('onboarding.step', { current: step, total: STEPS })}</span>
          <button type="button" className="btn" onClick={() => setStep((value) => Math.max(1, value - 1))} disabled={step === 1}>
            {t('onboarding.back')}
          </button>
          {step < STEPS ? (
            <button type="button" className="btn btn-primary" onClick={() => setStep((value) => Math.min(STEPS, value + 1))}>
              {t('onboarding.next')}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={finish}>
              {t('onboarding.finish')}
            </button>
          )}
        </div>
      }
    >
      <div className="onboarding">
        <div className="onboarding-steps" aria-hidden="true">
          {Array.from({ length: STEPS }, (_, index) => (
            <span key={index} className={`onboarding-dot ${index + 1 === step ? 'is-active' : ''} ${index + 1 < step ? 'is-done' : ''}`} />
          ))}
        </div>
        <h3>{title}</h3>
        <p className="onboarding-body">{body}</p>

        {step === 1 ? (
          <>
            <ul className="onboarding-facts">
              <li><Icon name="zap" size={14} /> {t('app.tagline')} — LangGraph.js 1.7.7</li>
              <li><Icon name="lock" size={14} /> {t('settings.keyMemoryOnly')}</li>
              <li><Icon name="database" size={14} /> {t('sidebar.storageNotice')}</li>
            </ul>
            <div className="onboarding-choice">
              <h4>{t('mode.firstRunTitle')}</h4>
              <p className="field-hint">{t('mode.firstRunBody')}</p>
              <div className="onboarding-actions">
                <button type="button" className="btn btn-primary" data-testid="onboarding-start-demo" onClick={onStartDemo}>
                  <Icon name="sparkle" size={14} /> {t('mode.startDemo')}
                </button>
                <button type="button" className="btn" onClick={() => setStep(2)}>
                  <Icon name="key" size={14} /> {t('mode.startReal')}
                </button>
              </div>
            </div>
          </>
        ) : null}

        {step === 2 ? (
          <div className="onboarding-provider">
            <ProviderSettings settings={settings} onUpdate={onUpdate} onProviderKey={onProviderKey} />
          </div>
        ) : null}

        {step === 3 ? (
          <div className="onboarding-status">
            {provider?.lastConnection ? (
              <>
                <span className={`badge ${provider.lastConnection.status === 'ok' ? 'badge-ok' : 'badge-danger'}`}>
                  <Icon name={provider.lastConnection.status === 'ok' ? 'check' : 'alert'} size={12} />
                  {provider.lastConnection.status}
                </span>
                <p>{provider.lastConnection.latencyMs ? `${provider.lastConnection.latencyMs}ms` : ''} {provider.lastConnection.error ?? ''}</p>
                <p className="field-hint">{t('settings.modelsFound', { count: provider.lastConnection.modelCount ?? provider.models.length })}</p>
              </>
            ) : (
              <div className="notice">
                <Icon name="info" size={16} />
                <p>{t('onboarding.connectionBody')}</p>
              </div>
            )}
            <div className="onboarding-provider">
              <ProviderSettings settings={settings} onUpdate={onUpdate} onProviderKey={onProviderKey} />
            </div>
          </div>
        ) : null}

        {step === 4 ? (
          <div className="onboarding-status">
            <span className={`badge ${readiness === 'supported' ? 'badge-ok' : readiness === 'unsupported' ? 'badge-danger' : ''}`}>
              {t('settings.toolCalling')}: {readiness}
            </span>
            <span className={`badge ${provider?.capability?.streaming === 'supported' ? 'badge-ok' : ''}`}>
              {t('settings.streaming')}: {provider?.capability?.streaming ?? 'unknown'}
            </span>
            <p className="field-hint">{t('settings.modelHelp')}</p>
            <div className="onboarding-provider">
              <ProviderSettings settings={settings} onUpdate={onUpdate} onProviderKey={onProviderKey} />
            </div>
          </div>
        ) : null}

        {step === 5 ? (
          <div className="onboarding-actions">
            <button type="button" className="btn btn-primary" onClick={onUseSample}>
              <Icon name="sparkle" size={14} /> {t('onboarding.useSample')}
            </button>
            <p className="field-hint">{t('sidebar.storageNotice')}</p>
          </div>
        ) : null}

        {step === 6 ? (
          <div className="onboarding-actions">
            <p>{t('chat.welcomeBody')}</p>
            <button type="button" className="btn btn-primary" onClick={finish}>
              <Icon name="play" size={14} /> {t('onboarding.finish')}
            </button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
