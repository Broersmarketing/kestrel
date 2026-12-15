/**
 * Every keyboard shortcut in the app, grouped by area, for the shortcuts dialog. The shell
 * implements the global ones; the chart engine handles navigation and drawing input while the
 * chart has focus; the chart area binds the drawing-tool and undo / redo combos.
 */

/** One row of the shortcuts list. */
export interface ShortcutEntry {
  /** What the shortcut does. */
  label: string;
  /** Alternative combos in `useHotkeys` syntax ('mod+k', 'shift+arrowleft'); any one of them works. */
  combos?: readonly string[];
  /** Key caps shown verbatim, for things that are not a single combo ("A–Z"). */
  literal?: readonly string[];
}

/** A titled group of shortcuts. */
export interface ShortcutGroup {
  id: string;
  title: string;
  /** When the shortcuts apply, if not everywhere. */
  note?: string;
  entries: readonly ShortcutEntry[];
}

/** Hotkey combos the shell binds; shared with the bindings so the list cannot drift from them. */
export const HOTKEYS = {
  search: ['/', 'mod+k'],
  shortcuts: ['?'],
  saveLayout: ['mod+s'],
  toggleSidebar: ['alt+w'],
  toggleTrading: ['alt+p'],
  quickSearch: ['mod+shift+k'],
  createAlert: ['alt+a'],
  screenshot: ['alt+s'],
} as const satisfies Record<string, readonly string[]>;

/** The shortcut groups, in display order. */
export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    id: 'global',
    title: 'Global',
    entries: [
      { label: 'Search symbols', combos: HOTKEYS.search },
      { label: 'Quick search for commands', combos: HOTKEYS.quickSearch },
      { label: 'Search by typing a ticker', literal: ['A–Z', '0–9'] },
      { label: 'Save the chart layout', combos: HOTKEYS.saveLayout },
      { label: 'Show or hide the watchlist and details', combos: HOTKEYS.toggleSidebar },
      { label: 'Show or hide the paper trading panel', combos: HOTKEYS.toggleTrading },
      { label: 'Price alerts', combos: HOTKEYS.createAlert },
      { label: 'Download a chart image', combos: HOTKEYS.screenshot },
      { label: 'Show keyboard shortcuts', combos: HOTKEYS.shortcuts },
      { label: 'Close a dialog, menu or drawer', combos: ['escape'] },
    ],
  },
  {
    id: 'chart',
    title: 'Chart navigation',
    note: 'While the chart has keyboard focus. With a pointer: drag to pan, scroll or pinch to zoom, double-click to reset.',
    entries: [
      { label: 'Move the crosshair one bar', combos: ['arrowleft', 'arrowright'] },
      { label: 'Move the crosshair ten bars', combos: ['shift+arrowleft', 'shift+arrowright'] },
      { label: 'Zoom in or out', combos: ['+', '-'] },
      { label: 'Jump to the oldest or newest bar', combos: ['home', 'end'] },
      { label: 'Reset the view', combos: ['0', 'r'] },
      { label: 'Hide the crosshair', combos: ['escape'] },
    ],
  },
  {
    id: 'drawing',
    title: 'Drawing',
    entries: [
      { label: 'Trend line', combos: ['alt+t'] },
      { label: 'Ray', combos: ['alt+y'] },
      { label: 'Horizontal level', combos: ['alt+h'] },
      { label: 'Horizontal ray', combos: ['alt+j'] },
      { label: 'Vertical line', combos: ['alt+v'] },
      { label: 'Cross line', combos: ['alt+c'] },
      { label: 'Rectangle', combos: ['alt+r'] },
      { label: 'Fibonacci retracement', combos: ['alt+f'] },
      { label: 'Move the crosshair price while a tool is armed', combos: ['arrowup', 'arrowdown'] },
      { label: 'Place a point at the crosshair', combos: ['enter', 'space'] },
      { label: 'Cancel the tool or deselect', combos: ['escape'] },
      { label: 'Delete the selected drawing', combos: ['delete', 'backspace'] },
      { label: 'Undo the last drawing change', combos: ['mod+z'] },
      { label: 'Redo', combos: ['mod+shift+z', 'mod+y'] },
    ],
  },
  {
    id: 'trading',
    title: 'Trading panel',
    note: 'Resizing works while the handle above the panel has keyboard focus.',
    entries: [
      { label: 'Show or hide the panel', combos: HOTKEYS.toggleTrading },
      { label: 'Make the panel taller or shorter', combos: ['arrowup', 'arrowdown'] },
      { label: 'Smallest or largest height', combos: ['home', 'end'] },
      { label: 'Collapse the panel', combos: ['enter'] },
    ],
  },
];
