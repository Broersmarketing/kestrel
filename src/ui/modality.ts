/**
 * Tracks whether the user's most recent interaction came from the keyboard or from a pointer.
 * Tooltips use it to appear on keyboard focus but not when focus moves because of a click or tap
 * (for example when a menu closes and hands focus back to its trigger).
 */

let keyboard = true;
let installed = false;

function install(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      keyboard = true;
    },
    true,
  );
  const onPointer = (): void => {
    keyboard = false;
  };
  document.addEventListener('pointerdown', onPointer, true);
  document.addEventListener('mousedown', onPointer, true);
  document.addEventListener('touchstart', onPointer, true);
}

/**
 * True when the last interaction was a key press (or when there has been no interaction yet, so
 * programmatic focus on first load counts as keyboard focus).
 */
export function isKeyboardModality(): boolean {
  install();
  return keyboard;
}

/** Starts listening for modality changes. Idempotent; called by components that depend on it. */
export function trackModality(): void {
  install();
}
