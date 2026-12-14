import type { ReactNode, RefObject } from 'react';
import { cx } from './cx';
import { useId } from './hooks/useId';
import { IconButton } from './IconButton';
import { Portal, PortalContainerContext } from './Portal';
import { useModal } from './useModal';
import './primitives.css';
import './Dialog.css';

/** Props for {@link Drawer}. */
export interface DrawerProps {
  /** Whether the drawer is shown. It is unmounted while false. */
  open: boolean;
  /** Called on Escape, backdrop click and the close button. */
  onClose: () => void;
  /** Heading text; labels the drawer for assistive technology. */
  title: ReactNode;
  /** Edge the sheet slides from: 'right' (tablet side panel) or 'bottom' (phone sheet). Default 'right'. */
  side?: 'right' | 'bottom';
  /** Hide the visible header (the title still labels the drawer). */
  hideHeader?: boolean;
  /** When false, Escape and backdrop clicks are ignored and the close button is hidden. Default true. */
  dismissable?: boolean;
  /** Footer content pinned under the scrollable body. */
  footer?: ReactNode;
  /** Element to focus on open. Default: `[data-autofocus]`, else the first tabbable in the body. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Accessible name of the close button. Default 'Close'. */
  closeLabel?: string;
  /** Class for the sheet surface. */
  className?: string;
  children?: ReactNode;
}

/**
 * A modal side sheet for the tablet/phone versions of panels (watchlist, details, order ticket).
 * Same modal behaviour as Dialog: native `<dialog>` top layer and focus trap, backdrop, Escape,
 * scroll lock and focus restore.
 */
export function Drawer({ open, onClose, title, side = 'right', hideHeader = false, dismissable = true, footer, initialFocusRef, closeLabel = 'Close', className, children }: DrawerProps) {
  const titleId = useId();
  const { element, fallback, dialogProps } = useModal({ onClose, dismissable, initialFocusRef });

  if (!open) return null;

  return (
    <Portal container={typeof document === 'undefined' ? null : document.body}>
      <dialog {...dialogProps} className={cx('k-modal', `k-modal--drawer-${side}`, fallback && 'k-modal--fallback')} aria-labelledby={titleId} aria-modal="true">
        <PortalContainerContext.Provider value={element}>
          <div className={cx('k-drawer', `k-drawer--${side}`, className)}>
            <header className={cx('k-dialog__header', hideHeader && 'k-visually-hidden')}>
              <div className="k-dialog__heading">
                <h2 id={titleId} className="k-dialog__title">
                  {title}
                </h2>
              </div>
              {dismissable && !hideHeader ? <IconButton icon="close" label={closeLabel} onClick={onClose} className="k-dialog__close" tooltipPlacement="bottom" /> : null}
            </header>
            <div className="k-dialog__body k-drawer__body" data-modal-body="">
              {children}
            </div>
            {footer ? <footer className="k-dialog__footer">{footer}</footer> : null}
          </div>
        </PortalContainerContext.Provider>
      </dialog>
    </Portal>
  );
}
