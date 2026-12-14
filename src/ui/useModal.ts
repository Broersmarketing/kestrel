import { useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, RefObject, SyntheticEvent } from 'react';
import { focusElement, getTabbable } from './dom';
import { useEvent } from './hooks/useEvent';
import { lockScroll, pushModalLayer } from './layers';

/** Options for {@link useModal}. */
export interface UseModalOptions {
  /** Called when the user asks to close (Escape, backdrop click). */
  onClose: () => void;
  /** When false, Escape and backdrop clicks are ignored. */
  dismissable: boolean;
  /** Element to focus on open. Falls back to `[data-autofocus]`, then the first tabbable in the body. */
  initialFocusRef?: RefObject<HTMLElement | null>;
}

/** What {@link useModal} returns: the element state and the props to spread on the `<dialog>`. */
export interface UseModalResult {
  /** The mounted `<dialog>` element (null until mounted). Provide it as the portal container. */
  element: HTMLDialogElement | null;
  /** True when the native modal API is unavailable and the scripted fallback is active. */
  fallback: boolean;
  dialogProps: {
    ref: (el: HTMLDialogElement | null) => void;
    onCancel: (event: SyntheticEvent<HTMLDialogElement>) => void;
    onClose: (event: SyntheticEvent<HTMLDialogElement>) => void;
    onKeyDown: (event: KeyboardEvent<HTMLDialogElement>) => void;
    onMouseDown: (event: MouseEvent<HTMLDialogElement>) => void;
    onClick: (event: MouseEvent<HTMLDialogElement>) => void;
  };
}

function supportsNativeModal(el: HTMLDialogElement): boolean {
  return typeof el.showModal === 'function';
}

/**
 * Behaviour shared by Dialog and Drawer. Mount the `<dialog>` only while the modal is open and
 * spread `dialogProps` on it.
 *
 * - Uses `showModal()` (top layer, inert page, native focus trap). Where it is missing, falls back
 *   to the `open` attribute plus a scripted Tab trap and Escape handling.
 * - Locks page scroll, registers the modal layer, moves focus in, and restores focus to the
 *   previously focused element on unmount.
 * - Escape (`cancel`) and backdrop clicks call `onClose` only when `dismissable`.
 */
export function useModal({ onClose, dismissable, initialFocusRef }: UseModalOptions): UseModalResult {
  const [element, setElement] = useState<HTMLDialogElement | null>(null);
  const fallback = element !== null && !supportsNativeModal(element);
  const requestClose = useEvent(() => {
    if (dismissable) onClose();
  });
  const pickInitialFocus = useEvent((el: HTMLDialogElement): HTMLElement => {
    const explicit = initialFocusRef?.current ?? el.querySelector<HTMLElement>('[data-autofocus]');
    if (explicit) return explicit;
    const body = el.querySelector<HTMLElement>('[data-modal-body]');
    const inBody = body ? getTabbable(body)[0] : undefined;
    return inBody ?? getTabbable(el)[0] ?? el;
  });

  useLayoutEffect(() => {
    if (!element) return;
    const active = document.activeElement;
    const previous = active instanceof HTMLElement && active !== document.body ? active : null;
    const native = supportsNativeModal(element);
    if (native) {
      if (!element.open) element.showModal();
    } else {
      element.setAttribute('open', '');
    }
    const releaseScroll = lockScroll();
    const releaseLayer = pushModalLayer(element);
    focusElement(pickInitialFocus(element));

    return () => {
      releaseLayer();
      releaseScroll();
      if (native && typeof element.close === 'function') {
        if (element.open) element.close();
      } else {
        element.removeAttribute('open');
      }
      focusElement(previous);
    };
  }, [element, pickInitialFocus]);

  // A press that starts on the backdrop and ends on it closes; a drag that starts inside does not.
  const pressRef = useRef({ onBackdrop: false });

  return {
    element,
    fallback,
    dialogProps: {
      ref: setElement,
      onCancel: (event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        requestClose();
      },
      onClose: (event) => {
        // The browser closed the dialog on its own (e.g. a repeated Escape). Keep state in sync.
        if (event.target !== event.currentTarget) return;
        const el = event.currentTarget;
        // Ignore the stale event from our own close() when the dialog has been shown again since.
        if (el.open) return;
        if (dismissable) onClose();
        else if (el.isConnected && supportsNativeModal(el) && !el.open) el.showModal();
      },
      onKeyDown: (event) => {
        const el = event.currentTarget;
        if (supportsNativeModal(el)) return;
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault();
          event.stopPropagation();
          requestClose();
          return;
        }
        if (event.key !== 'Tab') return;
        const tabbable = getTabbable(el);
        if (tabbable.length === 0) {
          event.preventDefault();
          return;
        }
        const first = tabbable[0];
        const last = tabbable[tabbable.length - 1];
        const current = document.activeElement;
        if (event.shiftKey && (current === first || current === el)) {
          event.preventDefault();
          focusElement(last);
        } else if (!event.shiftKey && current === last) {
          event.preventDefault();
          focusElement(first);
        }
      },
      onMouseDown: (event) => {
        pressRef.current.onBackdrop = event.target === event.currentTarget;
      },
      onClick: (event) => {
        const onBackdrop = pressRef.current.onBackdrop && event.target === event.currentTarget;
        pressRef.current.onBackdrop = false;
        if (onBackdrop) requestClose();
      },
    },
  };
}
