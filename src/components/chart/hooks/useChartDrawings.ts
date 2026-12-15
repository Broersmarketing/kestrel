import { useEffect, useMemo, useRef } from 'react';
import { useStore } from 'zustand';
import { withHiddenDrawings } from '../../../chart/drawings/edit';
import type { Drawing } from '../../../chart/drawings/types';
import { isDrawingShown } from '../../../chart/drawings/types';
import { selectDrawings, useChartStore, useToolsStore } from '../../../store';
import { toast } from '../../../ui';
import { isViewTool } from '../lib/drawingCommands';
import type { ChartViewStore } from '../viewStore';

const NO_DRAWINGS: readonly Drawing[] = Object.freeze([]);

/**
 * Two-way sync between the chart store's drawing state and the engine's drawing layer.
 *
 * Store to engine: the charted symbol's drawings, the armed tool, the selection, the style for
 * new drawings, magnet mode, and the rail's two modes (stay in drawing mode, lock all). While
 * drawings are hidden the engine gets an empty list and no drawing tool (measure and zoom still work).
 * Drawings hidden one by one, or limited to other intervals, are left out of the engine's list and
 * put back where they were when it reports a change. Engine to store: finished gestures
 * (`drawingsChange`), selection changes and `toolDone`.
 */
export function useChartDrawings(store: ChartViewStore): void {
  const chart = useStore(store, (state) => state.chart);
  const symbol = useChartStore((state) => state.symbol);
  const drawings = useChartStore(selectDrawings);
  const interval = useChartStore((state) => state.interval);
  const visible = useChartStore((state) => state.drawingsVisible);
  const tool = useChartStore((state) => state.activeTool);
  const selectedId = useChartStore((state) => state.selectedDrawingId);
  const style = useChartStore((state) => state.drawingStyle);
  const magnet = useChartStore((state) => state.magnet);
  const keepDrawing = useToolsStore((state) => state.keepDrawing);
  const lockAll = useToolsStore((state) => state.lockAllDrawings);
  /** What the engine is given: the drawings shown on this interval. The same array while all of them are. */
  const shown = useMemo(() => (drawings.every((drawing) => isDrawingShown(drawing, interval)) ? drawings : drawings.filter((drawing) => isDrawingShown(drawing, interval))), [drawings, interval]);
  /** The symbol whose drawings the engine currently holds; changes are written back to it. */
  const pushedSymbolRef = useRef<string | null>(null);

  useEffect(() => {
    if (!chart) return;
    chart.setDrawings(visible ? shown : NO_DRAWINGS);
    pushedSymbolRef.current = visible ? symbol : null;
  }, [chart, shown, visible, symbol]);

  useEffect(() => {
    chart?.setDrawingTool(visible || isViewTool(tool) ? tool : 'cursor');
  }, [chart, tool, visible]);

  useEffect(() => {
    // After the drawings effect, so a newly added drawing can be selected.
    chart?.setSelectedDrawing(visible ? selectedId : null);
  }, [chart, selectedId, visible, shown]);

  useEffect(() => {
    chart?.setDrawingStyle(style);
  }, [chart, style]);

  useEffect(() => {
    chart?.setMagnet(magnet);
  }, [chart, magnet]);

  useEffect(() => {
    chart?.setKeepDrawingTool(keepDrawing);
  }, [chart, keepDrawing]);

  useEffect(() => {
    chart?.setDrawingsLocked(lockAll);
  }, [chart, lockAll]);

  useEffect(() => {
    if (!chart) return;
    const offs = [
      chart.on('drawingsChange', (next) => {
        const target = pushedSymbolRef.current;
        if (target === null) return; // hidden: the engine's empty list must never overwrite the store
        const state = useChartStore.getState();
        const stored = state.drawingsBySymbol[target] ?? NO_DRAWINGS;
        const result = state.setDrawings(target, withHiddenDrawings(stored, next, state.interval));
        if (!result.ok) {
          toast({ id: 'chart-drawings-limit', tone: 'warn', title: 'Drawing not saved', description: result.error });
          if (target === useChartStore.getState().symbol) {
            const now = useChartStore.getState();
            chart.setDrawings(selectDrawings(now).filter((drawing) => isDrawingShown(drawing, now.interval)));
          }
        }
      }),
      chart.on('drawingSelect', (id) => {
        if (pushedSymbolRef.current !== null) useChartStore.getState().selectDrawing(id);
      }),
      chart.on('toolDone', () => useChartStore.getState().setActiveTool('cursor')),
      // Zooming in on a range is a view change made by hand: the range preset no longer describes it.
      chart.on('zoomArea', () => useChartStore.getState().clearActiveRangePreset()),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [chart]);
}
