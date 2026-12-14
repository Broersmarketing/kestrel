import type { ReactNode, RefObject } from 'react';
import { cx } from './cx';
import { useId } from './hooks/useId';
import { IconButton } from './IconButton';
import { Portal, PortalContainerContext } from './Portal';
import { useModal } from './useModal';
import './Dialog.css';

/** Props for {@link Dialog}. */
export interface DialogProps {
  /** Whether the dialog is shown. The dialog is unmounted while false. */
  open: boolean;
  /** Called when the user asks to close: Escape, backdrop click or the header close button. */
  onClose: () => void;
  /** Heading text; it labels the dialog for assistive technology. */
  title: ReactNode;
  /** Optional supporting line under the title; it describes the dialog (`aria-describedby`). */
  description?: ReactNode;
  /** Max inline size: sm 400px, md 560px, lg 800px. Default 'md'. */
  size?: 'sm' | 'md' | 'lg';
  /**
   * When false, Escape and backdrop clicks do nothing and the header close button is hidden; the
   * content must offer its own way out. Default true.
   */
  dismissable?: boolean;
  /** Footer content, usually action buttons (right-aligned; stacked full-width on phones). */
  footer?: ReactNode;
  /** Element to focus when the dialog opens. Default: `[data-autofocus]`, else the first tabbable in the body. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Accessible name of the header close button. Default 'Close'. */
  closeLabel?: string;
  /** Class for the dialog surface. */
  className?: string;
  /** Scrollable body content. */
  children?: ReactNode;
}

/**
 * A modal dialog built on the native `<dialog>` element (`showModal`): it sits in the top layer,
 * the rest of the page is inert and focus is trapped. It is labelled by its title, locks page
 * scroll, closes on Escape and backdrop click (unless `dismissable` is false) and restores focus
 * to the element that had it before opening. On phones it becomes a full-height bottom sheet.
 *
 * Popovers, menus and tooltips rendered inside it portal into the dialog automatically.
 */
export function Dialog({ open, onClose, title, description, size = 'md', dismissable = true, footer, initialFocusRef, closeLabel = 'Close', className, children }: DialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const { element, fallback, dialogProps } = useModal({ onClose, dismissable, initialFocusRef });

  if (!open) return null;

  return (
    <Portal container={typeof document === 'undefined' ? null : document.body}>
      <dialog
        {...dialogProps}
        className={cx('k-modal', 'k-modal--dialog', fallback && 'k-modal--fallback')}
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        aria-modal="true"
      >
        <PortalContainerContext.Provider value={element}>
          <div className={cx('k-dialog', `k-dialog--${size}`, className)}>
            <header className="k-dialog__header">
              <div className="k-dialog__heading">
                <h2 id={titleId} className="k-dialog__title">
                  {title}
                </h2>
                {description ? (
                  <p id={descriptionId} className="k-dialog__description">
                    {description}
                  </p>
                ) : null}
              </div>
              {dismissable ? <IconButton icon="close" label={closeLabel} onClick={onClose} className="k-dialog__close" tooltipPlacement="bottom" /> : null}
            </header>
            <div className="k-dialog__body" data-modal-body="">
              {children}
            </div>
            {footer ? <footer className="k-dialog__footer">{footer}</footer> : null}
          </div>
        </PortalContainerContext.Provider>
      </dialog>
    </Portal>
  );
}
