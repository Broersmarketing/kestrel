import { useState } from 'react';
import type { PointerEvent, RefObject } from 'react';
import { ChartLegend } from './ChartLegend';
import { ChartStatus } from './ChartStatus';
import { DrawingInspector } from './DrawingInspector';
import { FavoritesBar } from './FavoritesBar';
import { ToolHint } from './ToolHint';
import { useChartView, useChartViewStore } from './viewStore';
import { ZoomControls } from './ZoomControls';

/** A press this close to the top or bottom edge of the price pane is "under" the inspector docked there. */
const DOCK_BAND = 104;

/** Props for {@link PriceChart}. */
export interface PriceChartProps {
  /** The element the engine is created in (owned by ChartArea, which runs the engine hooks). */
  hostRef: RefObject<HTMLDivElement | null>;
  /** Render the floating drawing inspector inside the plot (false on phones, where it is docked below). */
  floatingInspector: boolean;
}

/**
 * The chart stage: the canvas host with everything that is laid over it — legends, the tool hint,
 * the drawing inspector, zoom controls and the loading / error / empty states.
 *
 * The floating inspector keeps out of the way of the drawing being edited: when the user presses
 * or drags on the canvas near the edge it is docked to, it moves to the opposite edge.
 */
export function PriceChart({ hostRef, floatingInspector }: PriceChartProps) {
  const store = useChartViewStore();
  const status = useChartView((state) => state.status);
  const dimmed = useChartView((state) => state.status === 'loading' && state.candles.length > 0);
  const [dock, setDock] = useState<'top' | 'bottom'>('top');

  const trackPointer = (event: PointerEvent<HTMLDivElement>): void => {
    if (!floatingInspector) return;
    if (event.type === 'pointermove' && event.buttons === 0) return;
    const host = hostRef.current;
    if (!host || !(event.target instanceof Node) || !host.contains(event.target)) return;
    const pane = store.getState().layout?.panes[0];
    if (!pane) return;
    const y = event.clientY - host.getBoundingClientRect().top - pane.top;
    if (y < DOCK_BAND) setDock('bottom');
    else if (y > pane.height - DOCK_BAND) setDock('top');
  };

  return (
    <div className="k-chart-stage" data-status={status} data-dimmed={dimmed ? '' : undefined} onPointerDownCapture={trackPointer} onPointerMoveCapture={trackPointer}>
      <div ref={hostRef} className="k-chart-stage__canvas" aria-busy={status === 'loading'} />
      <ChartLegend />
      <ToolHint />
      {floatingInspector ? <DrawingInspector variant="float" dock={dock} /> : null}
      {floatingInspector ? <FavoritesBar /> : null}
      <ZoomControls />
      <ChartStatus />
    </div>
  );
}
