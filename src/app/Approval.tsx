import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import { Modal } from '../ui/Modal';
import { Icon } from '../ui/Icons';
import type { PendingApproval } from '../agent/graph';
import type { ApprovalDecision } from '../agent/state';

export function ApprovalDialog({
  pending,
  onDecide,
}: {
  pending: PendingApproval[];
  onDecide: (decisions: ApprovalDecision[]) => void;
}) {
  const { t } = useI18n();
  const [choices, setChoices] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setChoices(Object.fromEntries(pending.map((item) => [item.id, true])));
  }, [pending]);

  const decide = (ids: string[], approved: boolean) => {
    onDecide(ids.map((id) => ({ toolCallId: id, approved })));
  };

  return (
    <Modal
      open={pending.length > 0}
      onClose={() => decide(pending.map((item) => item.id), false)}
      title={t('approval.title')}
      size="md"
      labelledBy="approval-title"
      dismissible={false}
      footer={
        <div className="modal-actions">
          <button type="button" data-testid="approval-deny" className="btn" onClick={() => decide(pending.map((item) => item.id), false)}>
            <Icon name="close" size={14} /> {t('approval.deny')}
          </button>
          <button
            type="button"
            data-testid="approval-approve"
            className="btn btn-primary"
            onClick={() => decide(pending.map((item) => (choices[item.id] ? item.id : '')).filter(Boolean), true)}
          >
            <Icon name="check" size={14} /> {t('approval.approve')}
          </button>
        </div>
      }
    >
      <p className="approval-intro">{t('approval.body', { count: pending.length })}</p>
      <ul className="approval-list">
        {pending.map((call) => (
          <li key={call.id} className={`approval-item ${choices[call.id] ? 'is-approved' : 'is-denied'}`}>
            <div className="approval-head">
              <span className="approval-tool">
                <Icon name="terminal" size={14} />
                {call.name}
              </span>
              <div className="approval-toggle" role="group" aria-label={`${call.name} decision`}>
                <button
                  type="button"
                  className={`btn btn-sm ${choices[call.id] ? 'btn-primary' : ''}`}
                  onClick={() => setChoices((value) => ({ ...value, [call.id]: true }))}
                  aria-pressed={choices[call.id] === true}
                >
                  {t('approval.allow')}
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${choices[call.id] === false ? 'btn-danger' : ''}`}
                  onClick={() => setChoices((value) => ({ ...value, [call.id]: false }))}
                  aria-pressed={choices[call.id] === false}
                >
                  {t('approval.block')}
                </button>
              </div>
            </div>
            <p className="approval-reason">{call.reason}</p>
            <details>
              <summary>{t('approval.arguments')}</summary>
              <pre className="json-view">{JSON.stringify(call.args, null, 2)}</pre>
            </details>
          </li>
        ))}
      </ul>
      <p className="warning-note">
        <Icon name="shield" size={14} /> {t('approval.injectionNote')}
      </p>
      <p className="field-hint">{t('approval.timeoutNote')}</p>
    </Modal>
  );
}
