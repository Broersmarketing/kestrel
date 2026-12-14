/**
 * Small DOM helpers shared by the UI kit. Pure functions over the DOM; no React state.
 */
import type { Ref, RefCallback } from 'react';

/** CSS selector matching elements that can normally receive keyboard focus via Tab. */
export const TABBABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Returns the tabbable descendants of `root` in DOM order. Elements inside a `hidden` or `inert`
 * subtree are skipped. Layout-based visibility is not checked (it is unavailable in jsdom).
 */
export function getTabbable(root: ParentNode): HTMLElement[] {
  const out: HTMLElement[] = [];
  root.querySelectorAll<HTMLElement>(TABBABLE_SELECTOR).forEach((el) => {
    if (el.closest('[hidden],[inert]')) return;
    out.push(el);
  });
  return out;
}

/** Focuses `el` without scrolling the page. Safe to call with null or a detached node. */
export function focusElement(el: HTMLElement | null | undefined): void {
  if (!el || !el.isConnected) return;
  el.focus({ preventScroll: true });
}

/**
 * Focuses `el` and scrolls it into view inside its nearest scroll container. Use it for roving
 * keyboard focus (menu items, tabs, segments), where the next item may be scrolled out of sight;
 * {@link focusElement} alone would leave it hidden. Safe to call with null or a detached node.
 */
export function focusAndReveal(el: HTMLElement | null | undefined): void {
  if (!el || !el.isConnected) return;
  el.focus({ preventScroll: true });
  // Not implemented in every environment (jsdom).
  if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/**
 * Combines several refs into one callback ref. Object refs are assigned, callback refs are called;
 * undefined entries are ignored.
 */
export function mergeRefs<T>(...refs: (Ref<T> | undefined)[]): RefCallback<T> {
  return (value) => {
    for (const ref of refs) {
      if (!ref) continue;
      if (typeof ref === 'function') ref(value);
      else ref.current = value;
    }
  };
}

/**
 * Runs the caller's handler first, then ours unless the caller called `preventDefault()`.
 * Lets consumers of cloned triggers veto the kit's built-in behaviour.
 */
export function composeHandlers<E extends { defaultPrevented: boolean }>(
  theirs: ((event: E) => void) | undefined,
  ours: (event: E) => void,
): (event: E) => void {
  return (event) => {
    theirs?.(event);
    if (!event.defaultPrevented) ours(event);
  };
}

/**
 * Merges props that a wrapper injects into a child element with the child's own props, so wrappers
 * can be nested (a Tooltip around a Button used as a Menu trigger).
 * - Event handlers (`on*` functions present on both sides) are chained: the child's own handler
 *   runs first and can veto the injected one with `preventDefault()`.
 * - `className` values are joined.
 * - Any other injected value replaces the child's; injected `undefined` values are ignored.
 * `ref` is not handled here: combine refs with {@link mergeRefs}.
 */
export function mergeProps<T extends object>(own: T, injected: object): T {
  const out: Record<string, unknown> = { ...(own as Record<string, unknown>) };
  for (const [key, value] of Object.entries(injected)) {
    if (value === undefined || key === 'ref') continue;
    const existing = out[key];
    if (/^on[A-Z]/.test(key) && typeof value === 'function' && typeof existing === 'function') {
      out[key] = composeHandlers(existing as (event: { defaultPrevented: boolean }) => void, value as (event: { defaultPrevented: boolean }) => void);
    } else if (key === 'className' && typeof value === 'string' && typeof existing === 'string') {
      out[key] = `${existing} ${value}`;
    } else {
      out[key] = value;
    }
  }
  return out as T;
}

/**
 * True when `target` is an element the user types into: text-like inputs, textareas, selects and
 * contenteditable regions. Checkboxes, radios, buttons and range inputs do not count.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (target as HTMLInputElement).type;
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image'].includes(type);
  }
  if (target instanceof HTMLElement) {
    if (target.isContentEditable) return true;
    const editable = target.closest('[contenteditable]');
    if (editable && editable.getAttribute('contenteditable') !== 'false') return true;
  }
  return false;
}

/** Turns an arbitrary string into something safe to embed in an element id. */
export function idSafe(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '_');
}
