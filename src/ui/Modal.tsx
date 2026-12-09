import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icons';

/**
 * Accessible modal: focus moves in, Escape closes, Tab stays inside, and the
 * page behind does not scroll. Used for settings, samples, approvals and the
 * tutorial so keyboard-only operation works everywhere.
 */
export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  size = 'md',
  closeLabel = 'Close',
  dismissible = true,
  labelledBy,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'full';
  closeLabel?: string;
  dismissible?: boolean;
  labelledBy?: string;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement as HTMLElement;
    const dialog = dialogRef.current;
    const focusable = () =>
      Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
    const first = focusable()[0];
    first?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && dismissible) {
        event.preventDefault();
        onClose();
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return;
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('modal-open');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('modal-open');
      previousFocus.current?.focus?.();
    };
  }, [open, onClose, dismissible]);

  if (!open) return null;
  return (
    <div className={`modal-layer modal-${size}`} role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && dismissible) onClose();
    }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={labelledBy ?? 'modal-title'} ref={dialogRef}>
        <header className="modal-head">
          <h2 id={labelledBy ?? 'modal-title'}>{title}</h2>
          {dismissible ? (
            <button type="button" className="icon-btn" onClick={onClose} aria-label={closeLabel}>
              <Icon name="close" />
            </button>
          ) : null}
        </header>
        <div className="modal-body">{children}</div>
        {footer ? <footer className="modal-foot">{footer}</footer> : null}
      </div>
    </div>
  );
}
