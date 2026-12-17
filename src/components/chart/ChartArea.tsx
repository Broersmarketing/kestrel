import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useChartStore } from '../../store';
import { registerActiveChart } from './activeChart';
import { DrawingInspector } from './DrawingInspector';
import { DrawingRail } from './DrawingRail';
import { useCandles } from './hooks/useCandles';
import { useChartDrawings } from './hooks/useChartDrawings';
import { useChartEngine } from './hooks/useChartEngine';
import { useChartHotkeys } from './hooks/useChartHotkeys';
import { useChartIndicators } from './hooks/useChartIndicators';
import { useChartOptions } from './hooks/useChartOptions';
import { useCompareSeries } from './hooks/useCompareSeries';
import { useElementWidth, useIsShown } from './hooks/useElementWidth';
import { useRangePresets } from './hooks/useRangePresets';
import { useReplay } from './hooks/useReplay';
import { useTradingLines } from './hooks/useTradingLines';
import { IndicatorSettingsDialog } from './IndicatorSettingsDialog';
import { IndicatorsDialog } from './IndicatorsDialog';
import { barsLabel } from './lib/labels';
import { PriceChart } from './PriceChart';
import { RangeBar } from './RangeBar';
import { ReplayBar } from './ReplayBar';
import { ChartViewContext, createChartViewStore } from './viewStore';
import type { ChartViewStore } from './viewStore';
import './ChartArea.css';

/** Chart areas narrower than this use the phone layout: tool strip on top, inspector docked below. */
const NARROW_WIDTH = 640;

interface ChartRuntimeProps {
  store: ChartViewStore;
  hostRef: RefObject<HTMLDivElement | null>;
  /** False while the chart area is not laid out (hidden phone view): global shortcuts are off. */
  shown: boolean;
}

/**
 * Renders nothing: runs the hooks that connect the stores, the data layer and the engine, so
 * their re-renders (symbol changes, drawing edits, fills) never touch the visible tree.
 */
function ChartRuntime({ store, hostRef, shown }: ChartRuntimeProps) {
  useChartEngine(store, hostRef);
  useChartOptions(store, hostRef);
  const loader = useCandles(store);
  useRangePresets(store, loader);
  useCompareSeries(store);
  useChartIndicators(store);
  useChartDrawings(store);
  useTradingLines(store);
  useReplay(store, hostRef);
  useChartHotkeys(store, shown);
  // The top bar's chart actions (screenshot, replay, quick search) act on this chart.
  useEffect(() => registerActiveChart(store, () => hostRef.current), [store, hostRef]);
  return null;
}

/** Visually hidden heading for the region, e.g. "BTCUSDT chart, 1 day bars". */
function ChartHeading() {
  const symbol = useChartStore((state) => state.symbol);
  const interval = useChartStore((state) => state.interval);
  return (
    <h2 className="sr-only">
      {symbol} chart, {barsLabel(interval)}
    </h2>
  );
}

/**
 * The main chart region. Self-contained: reads symbol / interval / indicators / drawings from the
 * stores, loads candles, owns the canvas chart, its legend, the drawing tool rail, the time-range
 * bar and zoom controls, and its own loading / empty / error states. Fills its parent (which is a
 * flex/grid cell with a definite size and `min-width: 0; min-height: 0`).
 */
export function ChartArea() {
  const [store] = useState(createChartViewStore);
  const sectionRef = useRef<HTMLElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const width = useElementWidth(sectionRef);
  const narrow = width !== null && width < NARROW_WIDTH;
  const shown = useIsShown(sectionRef);

  return (
    <ChartViewContext.Provider value={store}>
      <section ref={sectionRef} className="k-chart-area" aria-label="Chart" data-layout={narrow ? 'narrow' : 'wide'}>
        <ChartHeading />
        <ChartRuntime store={store} hostRef={hostRef} shown={shown} />
        <DrawingRail orientation={narrow ? 'horizontal' : 'vertical'} />
        <div className="k-chart-area__main">
          <PriceChart hostRef={hostRef} floatingInspector={!narrow} />
          {narrow ? <DrawingInspector variant="docked" /> : null}
          <ReplayBar />
          <RangeBar />
        </div>
        <IndicatorsDialog />
        <IndicatorSettingsDialog />
      </section>
    </ChartViewContext.Provider>
  );
}
