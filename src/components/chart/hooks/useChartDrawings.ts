import { useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import type { Drawing } from '../../../chart/drawings/types';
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
 * drawings are hidden the engine gets an empty list and no drawing tool (measure and zoom still work). Engine to store: finished gestures (`drawingsChange`), selection changes and `toolDone`.
 */
export function useChartDrawings(store: ChartViewStore): void {
  const chart = useStore(store, (state) => state.chart);
  const symbol = useChartStore((state) => state.symbol);
  const drawings = useChartStore(selectDrawings);
  const visible = useChartStore((state) => state.drawingsVisible);
  const tool = useChartStore((state) => state.activeTool);
  const selectedId = useChartStore((state) => state.selectedDrawingId);
  const style = useChartStore((state) => state.drawingStyle);
  const magnet = useChartStore((state) => state.magnet);
  const keepDrawing = useToolsStore((state) => state.keepDrawing);
  const lockAll = useToolsStore((state) => state.lockAllDrawings);
  /** The symbol whose drawings the engine currently holds; changes are written back to it. */
  const pushedSymbolRef = useRef<string | null>(null);

  useEffect(() => {
    if (!chart) return;
    chart.setDrawings(visible ? drawings : NO_DRAWINGS);
    pushedSymbolRef.current = visible ? symbol : null;
  }, [chart, drawings, visible, symbol]);

  useEffect(() => {
    chart?.setDrawingTool(visible || isViewTool(tool) ? tool : 'cursor');
  }, [chart, tool, visible]);

  useEffect(() => {
    // After the drawings effect, so a newly added drawing can be selected.
    chart?.setSelectedDrawing(visible ? selectedId : null);
  }, [chart, selectedId, visible, drawings]);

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
        const result = state.setDrawings(target, next);
        if (!result.ok) {
          toast({ id: 'chart-drawings-limit', tone: 'warn', title: 'Drawing not saved', description: result.error });
          if (target === useChartStore.getState().symbol) chart.setDrawings(selectDrawings(useChartStore.getState()));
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
