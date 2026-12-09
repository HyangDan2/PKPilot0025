import { useEffect } from 'react';
import { Icon } from '../ui/Icons';

export type Toast = { id: string; kind: 'info' | 'success' | 'error' | 'warning'; message: string };

export function Toasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: string) => void }) {
  useEffect(() => {
    if (!toasts.length) return;
    const timers = toasts.map((toast) =>
      setTimeout(() => onDismiss(toast.id), toast.kind === 'error' ? 8000 : 4000),
    );
    return () => timers.forEach(clearTimeout);
  }, [toasts, onDismiss]);

  if (!toasts.length) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.kind}`}>
          <Icon name={toast.kind === 'success' ? 'check' : toast.kind === 'error' ? 'alert' : toast.kind === 'warning' ? 'alert' : 'info'} size={15} />
          <span>{toast.message}</span>
          <button type="button" className="icon-btn icon-btn-sm" onClick={() => onDismiss(toast.id)} aria-label="Dismiss">
            <Icon name="close" size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
