/**
 * Keyboard map for the focused chart surface. Pure routing: it decides what a key means and calls
 * the matching action; the engine implements the actions.
 *
 *   ←/→            move the crosshair one bar (Shift = 10 bars)
 *   ↑/↓            move the crosshair price, only while a drawing tool is armed
 *   + / = , - / _  zoom in / out
 *   Home / End     jump to the oldest / newest bar
 *   Enter / Space  click at the crosshair (places a drawing point)
 *   Escape         cancel a drawing, deselect, or hide the keyboard crosshair
 *   Delete / Backspace   remove the selected drawing (handled by the drawing layer)
 *   0 / R          reset the view
 *
 * Tab is never handled (focus must be able to leave), and neither is anything with Ctrl, ⌘ or
 * Alt held, so browser and OS shortcuts keep working.
 */
import type { DrawingKey } from '../drawings/types';

/** Zoom step for the + and - keys. */
export const KEY_ZOOM_FACTOR = 1.25;

/** The parts of a KeyboardEvent the router reads. */
export interface ChartKey {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

/** What the router can ask the engine to do. */
export interface KeyActions {
  /** False while there are no bars; navigation keys are then left to the page. */
  hasData(): boolean;
  /** True when a drawing is selected, a tool is armed, or a drawing gesture is in progress. */
  drawingWantsKeys(): boolean;
  /** True when a drawing tool is armed or a drawing gesture is in progress. */
  toolArmed(): boolean;
  /** Offer a key to the drawing layer. Returns true if it used it. */
  drawingKey(key: DrawingKey): boolean;
  moveCrosshairBars(delta: number): void;
  moveCrosshairPrice(direction: 1 | -1, big: boolean): void;
  zoom(factor: number): void;
  jumpTo(end: 'oldest' | 'newest'): void;
  /** Click at the keyboard crosshair (shows it first if it is not visible). */
  activate(shiftKey: boolean): void;
  /** Hide the keyboard crosshair. Returns false if there was none. */
  hideCrosshair(): boolean;
  resetView(): void;
}

const DRAWING_KEYS: ReadonlySet<string> = new Set([
  'Escape',
  'Delete',
  'Backspace',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
]);

/**
 * Route one key press. Returns true when the chart used the key (the caller should then call
 * preventDefault) and false when it should be left to the browser.
 *
 * Escape, Delete, Backspace and the arrows are offered to the drawing layer first whenever a
 * drawing is selected or a tool is armed; only if it declines do they reach the chart.
 */
export function handleChartKey(event: ChartKey, actions: KeyActions): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  const key = event.key;

  if (DRAWING_KEYS.has(key) && actions.drawingWantsKeys()) {
    const used = actions.drawingKey({
      key,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
    });
    if (used) return true;
  }

  if (key === 'Escape') return actions.hideCrosshair();
  if (!actions.hasData()) return false;

  switch (key) {
    case 'ArrowLeft':
      actions.moveCrosshairBars(event.shiftKey ? -10 : -1);
      return true;
    case 'ArrowRight':
      actions.moveCrosshairBars(event.shiftKey ? 10 : 1);
      return true;
    case 'ArrowUp':
    case 'ArrowDown':
      // Vertical movement only matters for placing drawing points; otherwise let the page scroll.
      if (!actions.toolArmed()) return false;
      actions.moveCrosshairPrice(key === 'ArrowUp' ? 1 : -1, event.shiftKey);
      return true;
    case '+':
    case '=':
      actions.zoom(KEY_ZOOM_FACTOR);
      return true;
    case '-':
    case '_':
      actions.zoom(1 / KEY_ZOOM_FACTOR);
      return true;
    case 'Home':
      actions.jumpTo('oldest');
      return true;
    case 'End':
      actions.jumpTo('newest');
      return true;
    case 'Enter':
    case ' ':
    case 'Spacebar':
      actions.activate(event.shiftKey);
      return true;
    case '0':
    case 'r':
    case 'R':
      actions.resetView();
      return true;
    default:
      return false;
  }
}
