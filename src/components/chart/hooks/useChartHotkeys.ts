import { useMemo } from 'react';
import { DRAWING_TOOL_META, DRAWING_TYPES } from '../../../chart/drawings/types';
import type { DrawingTool } from '../../../chart/drawings/types';
import { useChartStore } from '../../../store';
import { useHotkeys } from '../../../ui';
import type { HotkeyBinding } from '../../../ui';
import { TOOL_SHORTCUTS, armTool, redoDrawings, undoDrawings } from '../lib/drawingCommands';
import type { ChartViewStore } from '../viewStore';

/**
 * Global keyboard shortcuts of the chart: Alt+T / Y / H / V / R / F arm a drawing tool (and move
 * focus to the chart surface, where the arrow keys and Enter place points), Escape returns to the
 * cursor, Mod+Z undoes and Mod+Shift+Z or Mod+Y redoes a drawing edit.
 */
export function useChartHotkeys(store: ChartViewStore, enabled: boolean): void {
  const toolArmed = useChartStore((state) => state.activeTool !== 'cursor');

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
      { combo: 'mod+z', handler: undoDrawings, description: 'Undo drawing change' },
      { combo: ['mod+shift+z', 'mod+y'], handler: redoDrawings, description: 'Redo drawing change' },
    ];
  }, [store, toolArmed]);

  useHotkeys(bindings, { enabled });
}
