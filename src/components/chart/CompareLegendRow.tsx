import type { CSSProperties } from 'react';
import { getSymbol } from '../../data';
import { formatPrice } from '../../lib/format';
import { useChartPrefsStore } from '../../store';
import { IconButton, PriceChange } from '../../ui';
import { useChartView } from './viewStore';
import type { CompareView } from './viewStore';
import { SourceLogo } from '../common/SourceLogo';

/** Props for {@link CompareLegendRow}. */
export interface CompareLegendRowProps {
  compare: CompareView;
}

/**
 * One comparison symbol in the chart legend: its colour key and ticker, its own close at the
 * crosshair (the newest bar without one) and its change since the bar both lines start from, plus
 * a remove button. While its bars load or after they fail, the row says so instead.
 */
export function CompareLegendRow({ compare }: CompareLegendRowProps) {
  const index = useChartView((state) => (state.crosshair ? state.crosshair.index : state.candles.length - 1));
  const info = getSymbol(compare.symbol);
  const value = index >= 0 ? (compare.closes[index] ?? null) : null;
  const base = compare.baseIndex !== null ? (compare.closes[compare.baseIndex] ?? null) : null;
  const percent = value !== null && base !== null && base !== 0 && index >= (compare.baseIndex ?? 0) ? ((value - base) / base) * 100 : null;

  return (
    <li className="k-legend-row k-legend-row--compare">
      <span className="k-legend-row__key" style={{ '--k-key': compare.color } as CSSProperties} aria-hidden="true" />
      <span className="k-legend-row__label">
        {compare.symbol}
        <SourceLogo symbol={compare.symbol} />
      </span>
      {compare.status === 'loading' ? <span className="k-legend-row__state">loading</span> : null}
      {compare.status === 'error' ? (
        <span className="k-legend-row__state" title={compare.error ?? undefined}>
          unavailable
        </span>
      ) : null}
      {compare.status === 'ready' ? (
        <span className="k-legend-row__values">
          <span className="num">{formatPrice(value, info?.pricePrecision ?? 2)}</span>
          {percent !== null ? <PriceChange percent={percent} size="sm" /> : null}
        </span>
      ) : null}
      <span className="k-legend-row__actions">
        <IconButton
          size="sm"
          icon="close"
          label={`Remove ${compare.symbol} from the comparison`}
          onClick={() => useChartPrefsStore.getState().removeCompareSymbol(compare.symbol)}
        />
      </span>
    </li>
  );
}
