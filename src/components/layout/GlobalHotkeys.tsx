import { useEffect } from 'react';
import { useUiStore } from '../../store';
import { isModalOpen, isTypingTarget, useBreakpoint, useEvent, useHotkeys } from '../../ui';
import { saveLayout } from '../layouts/layoutActions';
import { openSymbolSearch } from '../search/openSymbolSearch';
import { HOTKEYS } from '../settings/shortcuts';
import { toggleSidebar, toggleTrading } from './panels';

/** Widgets that give letter and digit keys their own meaning (type-ahead, grid navigation). */
const LETTER_KEY_WIDGETS = '[role="menu"],[role="listbox"],[role="tree"],[role="grid"]';

/**
 * App-wide keyboard shortcuts. Renders nothing.
 *
 *  - "/" or Mod+K opens the symbol search; so does typing a letter or digit while no text field,
 *    menu or dialog has the keyboard (the search then starts with that character).
 *  - Mod+S saves the chart layout, Alt+W toggles the watchlist / details region, Alt+P toggles
 *    the paper trading region, "?" opens the shortcuts list.
 */
export function GlobalHotkeys() {
  const breakpoint = useBreakpoint();

  useHotkeys([
    { combo: HOTKEYS.shortcuts, handler: () => useUiStore.getState().toggleDialog('shortcuts'), description: 'Show keyboard shortcuts' },
    { combo: '/', handler: () => openSymbolSearch(), description: 'Search symbols' },
    { combo: 'mod+k', handler: () => openSymbolSearch(), allowInInputs: true, description: 'Search symbols' },
    { combo: HOTKEYS.saveLayout, handler: saveLayout, allowInInputs: true, description: 'Save the chart layout' },
    { combo: HOTKEYS.toggleSidebar, handler: () => toggleSidebar(breakpoint), description: 'Show or hide the watchlist and details' },
    { combo: HOTKEYS.toggleTrading, handler: () => toggleTrading(breakpoint), description: 'Show or hide the paper trading panel' },
  ]);

  const onKeyDown = useEvent((event: KeyboardEvent) => {
    // Keys already used by the focused widget (the chart's "R", a menu's type-ahead) are prevented.
    if (event.defaultPrevented || event.isComposing || event.repeat) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!/^[a-z0-9]$/i.test(event.key)) return;
    if (isModalOpen() || isTypingTarget(event.target)) return;
    if (event.target instanceof Element && event.target.closest(LETTER_KEY_WIDGETS)) return;
    event.preventDefault();
    openSymbolSearch(event.key.toUpperCase());
  });

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onKeyDown]);

  return null;
}
