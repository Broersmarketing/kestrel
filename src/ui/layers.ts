/**
 * Bookkeeping for modal layers (Dialog, Drawer) and page scroll locking.
 *
 * A native modal `<dialog>` makes everything outside it inert, so floating UI that must stay usable
 * while a modal is open (toasts) portals into the top-most modal element. This module is the tiny
 * external store that tracks which element that is.
 */

const stack: HTMLElement[] = [];
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

/**
 * Registers `el` as the top-most modal layer. Returns a function that removes it again
 * (safe to call more than once).
 */
export function pushModalLayer(el: HTMLElement): () => void {
  stack.push(el);
  emit();
  return () => {
    const index = stack.lastIndexOf(el);
    if (index === -1) return;
    stack.splice(index, 1);
    emit();
  };
}

/** The top-most open modal element, or null when no modal is open. */
export function getTopModalLayer(): HTMLElement | null {
  return stack.length > 0 ? stack[stack.length - 1] : null;
}

/** True while at least one Dialog or Drawer is open. */
export function isModalOpen(): boolean {
  return stack.length > 0;
}

/** Subscribes to modal-layer changes (for `useSyncExternalStore`). Returns the unsubscribe function. */
export function subscribeModalLayers(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let scrollLocks = 0;
let previousOverflow = '';

/**
 * Prevents the page behind an overlay from scrolling. Locks are reference-counted, so nested
 * overlays are safe; the original `overflow` value is restored when the last lock is released.
 * Returns the release function (idempotent).
 */
export function lockScroll(): () => void {
  if (typeof document === 'undefined') return () => {};
  const root = document.documentElement;
  if (scrollLocks === 0) {
    previousOverflow = root.style.overflow;
    root.style.overflow = 'hidden';
  }
  scrollLocks += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    scrollLocks -= 1;
    if (scrollLocks === 0) root.style.overflow = previousOverflow;
  };
}
