import { useEffect } from 'react';
import { useStore } from 'zustand';
import type { ChartIndicator } from '../../../chart';
import { computeIndicator, findIndicatorDef } from '../../../indicators';
import type { IndicatorInstance, IndicatorResult } from '../../../indicators';
import { useChartStore } from '../../../store';
import type { Candle } from '../../../types';
import type { ChartViewStore } from '../viewStore';

interface CacheEntry {
  type: IndicatorInstance['type'];
  params: IndicatorInstance['params'];
  candles: readonly Candle[];
  result: IndicatorResult;
}

const HIDDEN_RESULT: IndicatorResult = Object.freeze({ plots: [] });

/**
 * Computes every indicator instance over the loaded bars and hands the results to the engine and
 * to the view store (for the legends).
 *
 * Results are memoised per instance on (type, parameters, candle array): changing one indicator's
 * settings recomputes only that one, changing a colour or the order recomputes nothing, and a
 * hidden indicator is not computed at all. A live tick replaces the candle array once, so each
 * visible indicator is recomputed once per tick and never in between. The work happens in the
 * same synchronous step as the data change, so the engine does not paint a frame in which bars
 * and indicator values disagree.
 */
export function useChartIndicators(store: ChartViewStore): void {
  const chart = useStore(store, (state) => state.chart);

  useEffect(() => {
    if (!chart) return;
    const cache = new Map<string, CacheEntry>();

    const sync = (): void => {
      const candles = store.getState().candles;
      const instances = useChartStore.getState().indicators;
      const all: ChartIndicator[] = [];
      const seen = new Set<string>();
      for (const instance of instances) {
        const def = findIndicatorDef(instance.type);
        if (!def) continue;
        seen.add(instance.id);
        let result = HIDDEN_RESULT;
        if (instance.visible) {
          const cached = cache.get(instance.id);
          if (cached && cached.candles === candles && cached.params === instance.params && cached.type === instance.type) {
            result = cached.result;
          } else {
            result = computeIndicator(instance, candles);
            cache.set(instance.id, { type: instance.type, params: instance.params, candles, result });
          }
        }
        all.push({ instance, shortName: def.shortName, placement: def.placement, result });
      }
      for (const id of Array.from(cache.keys())) {
        if (!seen.has(id)) cache.delete(id);
      }
      chart.setIndicators(all.filter((indicator) => indicator.instance.visible));
      store.setState({ indicators: all });
    };

    sync();
    const offCandles = store.subscribe((state, previous) => {
      if (state.candles !== previous.candles) sync();
    });
    const offConfig = useChartStore.subscribe((state, previous) => {
      if (state.indicators !== previous.indicators) sync();
    });
    return () => {
      offCandles();
      offConfig();
    };
  }, [chart, store]);
}
