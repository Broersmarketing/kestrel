/**
 * Actions on one selected drawing that the drawing toolbar and the keyboard share: copy, paste,
 * clone, hide, and the intervals it is shown on.
 */
import { copyDrawing } from '../../../chart/drawings/edit';
import type { Drawing } from '../../../chart/drawings/types';
import { DRAWING_TOOL_META, isDrawingShown } from '../../../chart/drawings/types';
import { INTERVAL_LABELS, INTERVALS } from '../../../types';
import type { Interval } from '../../../types';
import { selectSelectedDrawing, useChartStore } from '../../../store';
import { toast } from '../../../ui';

/** The drawing last copied. Kept for this session only. */
let copied: Drawing | null = null;

/** Whether there is a copied drawing to paste. */
export function hasCopiedDrawing(): boolean {
  return copied !== null;
}

/** Remembers `drawing` for `pasteDrawing`. */
export function copyDrawingToClipboard(drawing: Drawing): void {
  copied = drawing;
  toast({ id: 'chart-drawing-copy', title: `${DRAWING_TOOL_META[drawing.type].label} copied`, description: 'Paste it with ⌘V or Ctrl+V.', duration: 2500 });
}

/** Adds a copy of `drawing` to the charted symbol, selected. Reports a failure (a full chart) with a toast. */
export function cloneDrawing(drawing: Drawing): boolean {
  const state = useChartStore.getState();
  const result = state.addDrawing(state.symbol, copyDrawing(drawing));
  if (!result.ok) toast({ id: 'chart-drawings-limit', tone: 'warn', title: 'Drawing not saved', description: result.error });
  return result.ok;
}

/** Pastes the copied drawing onto the charted symbol. */
export function pasteDrawing(): boolean {
  return copied !== null && cloneDrawing(copied);
}

/** Copies the selected drawing, if there is one and it can be seen. Returns whether it did. */
export function copySelectedDrawing(): boolean {
  const state = useChartStore.getState();
  const drawing = selectSelectedDrawing(state);
  if (!drawing || !state.drawingsVisible || !isDrawingShown(drawing, state.interval)) return false;
  copyDrawingToClipboard(drawing);
  return true;
}

/** Hides a drawing from the chart (it stays in the drawings list, where it can be shown again). */
export function setDrawingHidden(drawing: Drawing, hidden: boolean): void {
  const state = useChartStore.getState();
  state.updateDrawing(state.symbol, drawing.id, { hidden: hidden ? true : undefined });
  if (hidden && state.selectedDrawingId === drawing.id) state.selectDrawing(null);
}

/** The intervals a drawing is shown on. */
export function shownIntervals(drawing: Pick<Drawing, 'intervals'>): readonly string[] {
  return drawing.intervals ?? INTERVALS;
}

/**
 * The patch that shows or hides a drawing on one interval. It cannot be hidden on all of them
 * (null then): that is what hiding the drawing is for. Showing it on all of them clears the limit.
 */
export function intervalsPatch(drawing: Pick<Drawing, 'intervals'>, interval: Interval, shown: boolean): { intervals: Interval[] | undefined } | null {
  const now = new Set(shownIntervals(drawing));
  if (shown) now.add(interval);
  else now.delete(interval);
  if (now.size === 0) return null;
  const next = INTERVALS.filter((entry) => now.has(entry));
  return { intervals: next.length === INTERVALS.length ? undefined : next };
}

/** Interval choices for the visibility menus: the value and its name. */
export const INTERVAL_CHOICES: readonly { interval: Interval; label: string }[] = INTERVALS.map((interval) => ({ interval, label: INTERVAL_LABELS[interval] }));
