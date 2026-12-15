/**
 * Drawing actions shared by the tool rail, the chart toolbar and the keyboard shortcuts, so that
 * every entry point gives the same feedback.
 */
import { DRAWING_TOOL_META, DRAWING_TYPES } from '../../../chart/drawings/types';
import type { DrawingTool, DrawingType } from '../../../chart/drawings/types';
import type { ActionResult } from '../../../store';
import { useChartStore } from '../../../store';
import type { IconName } from '../../../ui';
import { toast } from '../../../ui';

/** Keyboard shortcuts of the most used drawing tools. */
export const TOOL_SHORTCUTS: Partial<Record<DrawingType, string>> = {
  trendline: 'alt+t',
  ray: 'alt+y',
  hline: 'alt+h',
  hray: 'alt+j',
  vline: 'alt+v',
  crossLine: 'alt+c',
  rect: 'alt+r',
  fib: 'alt+f',
};

/** The original tools have their own icon names; the catalogue tools use `tool-<type>`. */
const OWN_ICONS: Partial<Record<DrawingTool, IconName>> = {
  cursor: 'cursor',
  trendline: 'trendline',
  ray: 'ray',
  hline: 'hline',
  hray: 'hray',
  vline: 'vline',
  rect: 'rect',
  fib: 'fib',
};

/** Icon of each drawing tool (and of the cursor). */
export const TOOL_ICONS = Object.fromEntries(
  (['cursor', ...DRAWING_TYPES] as DrawingTool[]).map((tool) => [tool, OWN_ICONS[tool] ?? (`tool-${tool}` as IconName)]),
) as Record<DrawingTool, IconName>;

export const UNDO_SHORTCUT = 'mod+z';
export const REDO_SHORTCUT = 'mod+shift+z';

/** True for the view tools (measure, zoom in): they draw nothing, so hidden drawings do not stop them. */
export function isViewTool(tool: DrawingTool): boolean {
  return tool !== 'cursor' && DRAWING_TOOL_META[tool].transient === true;
}

/**
 * Arms `tool` (or returns to the cursor). Drawing tools are unavailable while drawings are
 * hidden; in that case nothing is armed and a toast offers to show them again. The view tools
 * (measure, zoom in) are always available.
 * Returns true when the tool is now active.
 */
export function armTool(tool: DrawingTool): boolean {
  const state = useChartStore.getState();
  if (tool !== 'cursor' && !state.drawingsVisible && !isViewTool(tool)) {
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
