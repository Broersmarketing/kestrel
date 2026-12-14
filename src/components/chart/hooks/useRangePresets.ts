import { useEffect } from 'react';
import { useStore } from 'zustand';
import { rangePresetDef, useChartStore } from '../../../store';
import { presetWindow } from '../lib/range';
import { isCurrentSeries, monotonicNow } from '../viewStore';
import type { ChartViewStore } from '../viewStore';
import type { CandleLoader } from './useCandles';

/**
 * Applies range-preset requests from the chart store ("1D", "YTD", "All"...).
 *
 * A request is consumed only once the bars of the preset's interval are loaded for the charted
 * symbol. If the loaded bars do not reach back to the start of the window, older pages are fetched
 * first. Then the engine is told to show the window (`setVisibleTimeRange`, or `fitAll` for "All")
 * and the request is cleared.
 */
export function useRangePresets(store: ChartViewStore, loader: CandleLoader): void {
  const chart = useStore(store, (state) => state.chart);
  const status = useStore(store, (state) => state.status);
  const series = useStore(store, (state) => state.series);
  const request = useChartStore((state) => state.rangeRequest);

  useEffect(() => {
    if (!chart || !request || status !== 'ready' || !series) return;
    const config = useChartStore.getState();
    const def = rangePresetDef(request.preset);
    if (!def) {
      config.clearRangeRequest(request.nonce);
      return;
    }
    // Bars of another symbol or interval are still on screen: wait for the load to finish.
    if (!isCurrentSeries(series, config.symbol, config.interval) || def.interval !== series.interval) return;
    const candles = store.getState().candles;
    if (candles.length === 0) return;

    let active = true;
    const window = presetWindow(def.id, series.interval, candles[candles.length - 1].time, Date.now());
    void loader.ensureHistory(window.from).then((ok) => {
      if (!active || !ok || store.getState().series !== series) return;
      store.setState({ presetAppliedAt: monotonicNow() });
      if (window.from === null) chart.fitAll();
      else chart.setVisibleTimeRange(window.from, window.to);
      useChartStore.getState().clearRangeRequest(request.nonce);
    });
    return () => {
      active = false;
    };
  }, [chart, request, status, series, store, loader]);
}
