/**
 * Drawing actions shared by the tool rail, the chart toolbar and the keyboard shortcuts, so that
 * every entry point gives the same feedback.
 */
import type { DrawingTool, DrawingType } from '../../../chart/drawings/types';
import type { ActionResult } from '../../../store';
import { useChartStore } from '../../../store';
import type { IconName } from '../../../ui';
import { toast } from '../../../ui';

/** Keyboard shortcut of each drawing tool. */
export const TOOL_SHORTCUTS: Record<DrawingType, string> = {
  trendline: 'alt+t',
  ray: 'alt+y',
  hline: 'alt+h',
  vline: 'alt+v',
  rect: 'alt+r',
  fib: 'alt+f',
};

/** Icon of each drawing tool (and of the cursor). */
export const TOOL_ICONS: Record<DrawingTool, IconName> = {
  cursor: 'cursor',
  trendline: 'trendline',
  ray: 'ray',
  hline: 'hline',
  vline: 'vline',
  rect: 'rect',
  fib: 'fib',
};

export const UNDO_SHORTCUT = 'mod+z';
export const REDO_SHORTCUT = 'mod+shift+z';

/**
 * Arms `tool` (or returns to the cursor). Drawing tools are unavailable while drawings are
 * hidden; in that case nothing is armed and a toast offers to show them again.
 * Returns true when the tool is now active.
 */
export function armTool(tool: DrawingTool): boolean {
  const state = useChartStore.getState();
  if (tool !== 'cursor' && !state.drawingsVisible) {
    toast({
      id: 'chart-drawings-hidden',
      tone: 'warn',
      title: 'Drawings are hidden',
      description: 'Show drawings to use the drawing tools.',
      action: { label: 'Show drawings', onClick: () => showDrawings() },
    });
    return false;
  }
  state.setActiveTool(tool);
  return true;
}

/** Makes drawings visible again. */
export function showDrawings(): void {
  const state = useChartStore.getState();
  if (!state.drawingsVisible) state.toggleDrawingsVisible();
}

/** Shows or hides all drawings. Hiding also disarms the tool and drops the selection. */
export function toggleDrawingsVisible(): void {
  const state = useChartStore.getState();
  if (state.drawingsVisible) {
    state.setActiveTool('cursor');
    state.selectDrawing(null);
  }
  state.toggleDrawingsVisible();
}

function reportTravel(result: ActionResult<{ symbols: string[] }>, verb: 'Undid' | 'Redid'): void {
  if (!result.ok) {
    toast({ id: 'chart-undo', title: result.error });
    return;
  }
  const charted = useChartStore.getState().symbol;
  const elsewhere = result.symbols.filter((symbol) => symbol !== charted);
  // A change on the charted symbol is visible on the chart; one on another symbol is not.
  if (elsewhere.length > 0) {
    toast({ id: 'chart-undo', title: `${verb} a drawing change on ${elsewhere.join(', ')}` });
  }
}

/** Undoes the latest drawing edit and says so when it happened on a symbol that is not charted. */
export function undoDrawings(): void {
  reportTravel(useChartStore.getState().undoDrawings(), 'Undid');
}

/** Re-applies the drawing edit most recently undone. */
export function redoDrawings(): void {
  reportTravel(useChartStore.getState().redoDrawings(), 'Redid');
}
