import { useState } from 'react';
import { useI18n } from '../i18n/I18nProvider';
import { Icon } from '../ui/Icons';
import type { WorkspaceLock } from './useWorkspaceLock';

/**
 * Read-only / lock recovery UI (WO-BNA-HF01 · FIX-07).
 *
 * The banner names the cause instead of only dimming the composer, offers a
 * manual retry, and shows the lock status detail (lock name, owner, waiting
 * request and the recent state transitions) so a stuck tab can be diagnosed.
 * When the other tab releases the workspace the hook re-acquires it and this
 * banner disappears on its own — no reload.
 */
export function LockNotice({ lock, onRetry }: { lock: WorkspaceLock; onRetry?: () => void }) {
  const { t } = useI18n();
  const [retrying, setRetrying] = useState(false);
  const visible = lock.state === 'contended' || lock.state === 'error' || lock.state === 'unsupported';
  if (!visible) return null;

  const kind = lock.state === 'error' ? 'error' : lock.state === 'unsupported' ? 'info' : 'warn';
  const title =
    lock.state === 'contended'
      ? t('lock.contended')
      : lock.state === 'error'
        ? t('lock.error')
        : t('lock.unsupported');
  const body =
    lock.state === 'contended' ? t('lock.contendedBody') : lock.state === 'error' ? t('lock.errorBody') : t('lock.unsupportedBody');

  const retry = () => {
    setRetrying(true);
    onRetry?.();
    setTimeout(() => setRetrying(false), 900);
  };

  return (
    <div className={`banner banner-lock banner-${kind}`} role="status" data-testid="lock-banner" data-lock-state={lock.state}>
      <Icon name={lock.state === 'error' ? 'alert' : 'lock'} size={15} />
      <div className="banner-lock-body">
        <strong>{title}</strong>
        <p>{body}</p>
        <details className="lock-detail" data-testid="lock-detail">
          <summary>{t('lock.detail')}</summary>
          <dl className="kv">
            <dt>{t('lock.name')}</dt>
            <dd>{lock.lockName ?? '—'}</dd>
            <dt>{t('lock.owner')}</dt>
            <dd data-testid="lock-owner">{lock.state === 'contended' ? t('lock.waiting') : lock.state}</dd>
            <dt>{t('lock.events')}</dt>
            <dd>
              <ol className="lock-events" data-testid="lock-events">
                {lock.events.slice(-6).map((event, index) => (
                  <li key={`${event.at}-${index}`}>
                    <code>{event.state}</code>
                    <span>{new Date(event.at).toLocaleTimeString()}</span>
                    {event.note ? <small>{event.note}</small> : null}
                  </li>
                ))}
              </ol>
            </dd>
          </dl>
        </details>
      </div>
      {lock.state !== 'unsupported' ? (
        <button type="button" className="btn btn-sm" data-testid="lock-retry" onClick={retry} disabled={retrying}>
          <Icon name="refresh" size={12} /> {retrying ? t('lock.retrying') : t('lock.retry')}
        </button>
      ) : null}
    </div>
  );
}
