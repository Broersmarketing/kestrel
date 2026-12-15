import { useMemo } from 'react';
import { DRAWING_TOOL_META, DRAWING_TYPES } from '../../../chart/drawings/types';
import type { DrawingTool } from '../../../chart/drawings/types';
import { selectSelectedDrawing, useChartStore } from '../../../store';
import { useHotkeys } from '../../../ui';
import type { HotkeyBinding } from '../../../ui';
import { TOOL_SHORTCUTS, armTool, redoDrawings, undoDrawings } from '../lib/drawingCommands';
import { copySelectedDrawing, pasteDrawing } from '../lib/drawingActions';
import type { ChartViewStore } from '../viewStore';

/**
 * Global keyboard shortcuts of the chart: Alt+T / Y / H / V / R / F arm a drawing tool (and move
 * focus to the chart surface, where the arrow keys and Enter place points), Escape returns to the
 * cursor, Mod+Z undoes and Mod+Shift+Z or Mod+Y redoes a drawing edit, Mod+C copies the selected
 * drawing and Mod+V pastes it.
 */
export function useChartHotkeys(store: ChartViewStore, enabled: boolean): void {
  const toolArmed = useChartStore((state) => state.activeTool !== 'cursor');
  const drawingSelected = useChartStore((state) => selectSelectedDrawing(state) !== null);

  const bindings = useMemo<HotkeyBinding[]>(() => {
    const arm = (tool: DrawingTool): void => {
      if (armTool(tool)) store.getState().chart?.focus();
    };
    return [
      ...DRAWING_TYPES.flatMap((type): HotkeyBinding[] => {
        const combo = TOOL_SHORTCUTS[type];
        return combo ? [{ combo, handler: () => arm(type), description: DRAWING_TOOL_META[type].label }] : [];
      }),
      {
        combo: 'escape',
        handler: () => useChartStore.getState().setActiveTool('cursor'),
        enabled: toolArmed,
        description: 'Back to the cursor',
      },
      {
        combo: 'mod+c',
        // Text the user selected on the page is theirs to copy; the browser's own copy is left alone either way.
        handler: () => {
          if (window.getSelection()?.toString() === '') copySelectedDrawing();
        },
        enabled: drawingSelected,
        preventDefault: false,
        description: 'Copy the selected drawing',
      },
      { combo: 'mod+v', handler: () => void pasteDrawing(), preventDefault: false, description: 'Paste the copied drawing' },
      { combo: 'mod+z', handler: undoDrawings, description: 'Undo drawing change' },
      { combo: ['mod+shift+z', 'mod+y'], handler: redoDrawings, description: 'Redo drawing change' },
    ];
  }, [store, toolArmed, drawingSelected]);

  useHotkeys(bindings, { enabled });
}
