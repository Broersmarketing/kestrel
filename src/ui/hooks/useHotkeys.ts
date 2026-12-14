import { useEffect, useMemo } from 'react';
import { isTypingTarget } from '../dom';
import { isModalOpen } from '../layers';
import { matchesHotkey, parseHotkey } from './hotkeys';
import type { ParsedHotkey } from './hotkeys';
import { useEvent } from './useEvent';

/** One declarative keyboard shortcut. */
export interface HotkeyBinding {
  /**
   * Combo or list of alternative combos: `'mod+k'`, `'shift+/'`, `'escape'`, `'?'`, `['+', '=']`.
   * `mod` is Command on Apple platforms and Control elsewhere.
   */
  combo: string | readonly string[];
  /** Called when the combo is pressed. */
  handler: (event: KeyboardEvent) => void;
  /** Also fire while the user is typing in an input, textarea, select or contenteditable. Default false. */
  allowInInputs?: boolean;
  /** Also fire while a modal Dialog or Drawer is open. Default false. */
  allowInModal?: boolean;
  /** Also fire for auto-repeated keydown events while the key is held. Default false. */
  allowRepeat?: boolean;
  /** Call `preventDefault()` on a match. Default true. */
  preventDefault?: boolean;
  /** Set false to switch this binding off without removing it. Default true. */
  enabled?: boolean;
  /** Human description, for a shortcuts cheat-sheet. Not used by the hook. */
  description?: string;
}

/** Options for {@link useHotkeys}. */
export interface UseHotkeysOptions {
  /** Master switch for every binding. Default true. */
  enabled?: boolean;
  /** Where to listen. Default `window`. */
  target?: Window | Document | HTMLElement | null;
}

/**
 * Registers global keyboard shortcuts for as long as the component is mounted.
 *
 * - Events from inputs, textareas, selects and contenteditable regions are ignored unless the
 *   binding sets `allowInInputs`.
 * - Events are ignored while a modal Dialog/Drawer is open unless the binding sets `allowInModal`.
 * - Events already handled (`defaultPrevented`, e.g. Escape closing a popover, menu typeahead) and
 *   IME composition events are always ignored.
 * - The first matching binding wins. `bindings` may be a new array every render; the listener is
 *   attached once and removed on unmount.
 */
export function useHotkeys(bindings: readonly HotkeyBinding[], options: UseHotkeysOptions = {}): void {
  const { enabled = true, target } = options;

  const parsed = useMemo(() => {
    const cache = new Map<string, ParsedHotkey>();
    return (combo: string): ParsedHotkey => {
      let hit = cache.get(combo);
      if (!hit) {
        hit = parseHotkey(combo);
        cache.set(combo, hit);
      }
      return hit;
    };
  }, []);

  const onKeyDown = useEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    const typing = isTypingTarget(event.target);
    const modal = isModalOpen();
    for (const binding of bindings) {
      if (binding.enabled === false) continue;
      if (typing && !binding.allowInInputs) continue;
      if (modal && !binding.allowInModal) continue;
      if (event.repeat && !binding.allowRepeat) continue;
      const combos = typeof binding.combo === 'string' ? [binding.combo] : binding.combo;
      if (!combos.some((combo) => matchesHotkey(event, parsed(combo)))) continue;
      if (binding.preventDefault !== false) event.preventDefault();
      binding.handler(event);
      return;
    }
  });

  useEffect(() => {
    if (!enabled) return;
    const node: Window | Document | HTMLElement | null = target === undefined ? (typeof window === 'undefined' ? null : window) : target;
    if (!node) return;
    const listener = (event: Event): void => onKeyDown(event as KeyboardEvent);
    node.addEventListener('keydown', listener);
    return () => node.removeEventListener('keydown', listener);
  }, [enabled, target, onKeyDown]);
}
