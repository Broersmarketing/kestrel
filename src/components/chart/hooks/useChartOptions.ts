import { useEffect } from 'react';
import type { RefObject } from 'react';
import { useStore } from 'zustand';
import { useChartStore, useToolsStore } from '../../../store';
import { useDataSource } from '../../common/useDataSource';
import { chartAriaLabel } from '../lib/labels';
import type { ChartViewStore } from '../viewStore';

/**
 * Pushes the simple chart settings to the engine (chart type, volume, cursor mode) and
 * keeps the chart surface's accessible name in step with the charted series, e.g.
 * "BTCUSDT price chart, 1 day bars, real-time data".
 */
export function useChartOptions(store: ChartViewStore, hostRef: RefObject<HTMLDivElement | null>): void {
  const chart = useStore(store, (state) => state.chart);
  const symbol = useChartStore((state) => state.symbol);
  const interval = useChartStore((state) => state.interval);
  const chartType = useChartStore((state) => state.chartType);
  const showVolume = useChartStore((state) => state.showVolume);
  const cursorMode = useToolsStore((state) => state.cursorMode);
  const source = useDataSource(symbol);

  useEffect(() => {
    chart?.setChartType(chartType);
  }, [chart, chartType]);

  useEffect(() => {
    chart?.setShowVolume(showVolume);
  }, [chart, showVolume]);

  useEffect(() => {
    chart?.setCursorMode(cursorMode);
  }, [chart, cursorMode]);

  useEffect(() => {
    if (!chart) return;
    // The engine names its surface once, at creation; the series changes afterwards.
    const surface = hostRef.current?.querySelector('[role="application"]');
    surface?.setAttribute('aria-label', chartAriaLabel(symbol, interval));
    // `source` is not read here, but the label's last part follows it.
  }, [chart, symbol, interval, hostRef, source]);
}
