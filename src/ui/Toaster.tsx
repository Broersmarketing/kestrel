import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './cx';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { getTopModalLayer, subscribeModalLayers } from './layers';
import { MAX_VISIBLE_TOASTS, dismissToast, getToasts, subscribeToasts } from './toastStore';
import type { ToastRecord, ToastTone } from './toastStore';
import './Toaster.css';

const EMPTY: readonly ToastRecord[] = [];
const SWIPE_DISMISS_PX = 72;

const TONE_ICON: Record<ToastTone, IconName> = {
  neutral: 'info',
  success: 'check',
  warn: 'warning',
  danger: 'warning',
};

const TONE_LABEL: Record<ToastTone, string> = {
  neutral: 'Notice',
  success: 'Success',
  warn: 'Warning',
  danger: 'Error',
};

interface ToastItemProps {
  record: ToastRecord;
  paused: boolean;
  dismissLabel: string;
}

function ToastItem({ record, paused, dismissLabel }: ToastItemProps) {
  const remainingRef = useRef(record.duration);
  const [dragX, setDragX] = useState(0);
  const dragRef = useRef<{ pointerId: number; startX: number } | null>(null);

  // Restart the countdown from the full duration when the toast is replaced.
  useEffect(() => {
    remainingRef.current = record.duration;
  }, [record.revision, record.duration]);

  useEffect(() => {
    if (paused || !Number.isFinite(remainingRef.current)) return;
    const startedAt = Date.now();
    const timer = window.setTimeout(() => dismissToast(record.id), remainingRef.current);
    return () => {
      window.clearTimeout(timer);
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAt));
    };
  }, [paused, record.id, record.revision]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest('button')) return;
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX };
    // Keep receiving moves when the pointer leaves the toast mid-swipe (not available in jsdom).
    if (typeof event.currentTarget.setPointerCapture === 'function') {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // The pointer is already gone; the swipe simply ends on pointerup/cancel.
      }
    }
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setDragX(event.clientX - drag.startX);
  };
  const endDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (Math.abs(event.clientX - drag.startX) >= SWIPE_DISMISS_PX) dismissToast(record.id);
    else setDragX(0);
  };
  const cancelDrag = (): void => {
    dragRef.current = null;
    setDragX(0);
  };

  const dragging = dragX !== 0;
  return (
    <div
      className={cx('k-toast', `k-toast--${record.tone}`, dragging && 'k-toast--dragging')}
      style={dragging ? { transform: `translateX(${dragX}px)`, opacity: Math.max(0.3, 1 - Math.abs(dragX) / 220) } : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={cancelDrag}
      data-tone={record.tone}
    >
      <span className="k-toast__icon">
        <Icon name={TONE_ICON[record.tone]} size={16} label={TONE_LABEL[record.tone]} />
      </span>
      <div className="k-toast__text">
        <div className="k-toast__title">{record.title}</div>
        {record.description ? <div className="k-toast__description">{record.description}</div> : null}
      </div>
      {record.action ? (
        <button
          type="button"
          className="k-toast__action"
          onClick={() => {
            record.action?.onClick();
            dismissToast(record.id);
          }}
        >
          {record.action.label}
        </button>
      ) : null}
      <button type="button" className="k-toast__close" aria-label={`${dismissLabel}: ${record.title}`} onClick={() => dismissToast(record.id)}>
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

/** Props for {@link Toaster}. */
export interface ToasterProps {
  /** Accessible name of the notification region. Default 'Notifications'. */
  label?: string;
  /** Accessible name prefix of each toast's dismiss button. Default 'Dismiss'. */
  dismissLabel?: string;
  className?: string;
}

/**
 * Renders the toasts raised with `toast()`. Mount it once near the root of the app.
 *
 * - Two live regions: polite for ordinary toasts, assertive for 'danger'.
 * - At most four toasts are visible; the rest queue. Timers pause while the pointer is over the
 *   stack or focus is inside it.
 * - Each toast can be dismissed with its button or by swiping it sideways.
 * - Bottom-right on desktop, top of the screen on phones. While a modal Dialog or Drawer is open
 *   the stack moves into it, so toasts stay visible and usable above the modal.
 */
export function Toaster({ label = 'Notifications', dismissLabel = 'Dismiss', className }: ToasterProps) {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, () => EMPTY);
  const modalLayer = useSyncExternalStore(subscribeModalLayers, getTopModalLayer, () => null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  // One host element for the Toaster's lifetime. It is moved (not re-created) between
  // document.body and the top-most modal, so toasts keep their timers and the live regions persist.
  const [host] = useState<HTMLDivElement | null>(() => {
    if (typeof document === 'undefined') return null;
    const element = document.createElement('div');
    element.className = 'k-toaster-host';
    return element;
  });
  useLayoutEffect(() => {
    if (!host) return;
    const parent = modalLayer ?? document.body;
    if (host.parentNode !== parent) parent.appendChild(host);
  }, [host, modalLayer]);
  useLayoutEffect(() => {
    return () => host?.remove();
  }, [host]);

  const visible = toasts.slice(0, MAX_VISIBLE_TOASTS);
  const paused = hovered || focused;
  const assertive = visible.filter((item) => item.tone === 'danger');
  const polite = visible.filter((item) => item.tone !== 'danger');

  // Nothing to hover or focus once the stack is empty; make sure timers are not left paused.
  useEffect(() => {
    if (visible.length === 0) {
      setHovered(false);
      setFocused(false);
    }
  }, [visible.length]);

  if (!host) return null;

  const renderList = (items: readonly ToastRecord[], live: 'polite' | 'assertive') => (
    <div className="k-toaster__list" role={live === 'assertive' ? 'alert' : 'status'} aria-live={live} aria-atomic="false" aria-relevant="additions text">
      {items.map((record) => (
        <ToastItem key={record.id} record={record} paused={paused} dismissLabel={dismissLabel} />
      ))}
    </div>
  );

  return createPortal(
    <section
      className={cx('k-toaster', className)}
      aria-label={label}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      {renderList(assertive, 'assertive')}
      {renderList(polite, 'polite')}
    </section>,
    host,
  );
}
