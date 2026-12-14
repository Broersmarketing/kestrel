import { useState } from 'react';
import { getSymbol } from '../../data';
import { formatCompact, formatPrice } from '../../lib/format';
import { useChartStore } from '../../store';
import type { Candle, Interval } from '../../types';
import { IconButton, PriceChange } from '../../ui';
import { CompareLegendRow } from './CompareLegendRow';
import { IndicatorLegendRow } from './IndicatorLegendRow';
import { barsLabel } from './lib/labels';
import { isCurrentSeries, useChartView } from './viewStore';
import type { ChartViewState } from './viewStore';
import './Legend.css';
import { SourceLogo } from '../common/SourceLogo';
import { SymbolAvatar } from '../common/SymbolAvatar';

/** Plots narrower than this start with the legend collapsed to one compact line and use compact row actions. */
const COMPACT_PLOT_WIDTH = 520;
const EDGE = 8;

function shownCandle(state: ChartViewState): Candle | null {
  if (state.crosshair) return state.crosshair.candle;
  return state.candles[state.candles.length - 1] ?? null;
}

function shownPrevClose(state: ChartViewState): number | null {
  if (state.crosshair) return state.crosshair.prevClose;
  return state.candles[state.candles.length - 2]?.close ?? null;
}

interface BarValuesProps {
  symbol: string;
  interval: Interval;
  precision: number;
  compact: boolean;
}

/** O H L C, change and volume of the bar under the crosshair (the newest bar without one). */
function BarValues({ symbol, interval, precision, compact }: BarValuesProps) {
  const ready = useChartView((state) => state.status === 'ready' && isCurrentSeries(state.series, symbol, interval));
  const loading = useChartView((state) => state.status === 'loading');
  const candle = useChartView(shownCandle);
  const prevClose = useChartView(shownPrevClose);

  if (!ready || !candle) {
    return loading ? <span className="k-legend__pending">Loading…</span> : null;
  }
  const reference = prevClose ?? candle.open;
  const change = candle.close - reference;
  const percent = reference !== 0 ? (change / reference) * 100 : null;
  const direction = candle.close > candle.open ? 'up' : candle.close < candle.open ? 'down' : 'flat';
  const pair = (short: string, full: string, value: number) => (
    <span className="k-legend__pair">
      <abbr title={full}>{short}</abbr>
      <span className="num k-legend__num">{formatPrice(value, precision)}</span>
    </span>
  );

  return (
    <span className="k-legend__bar" data-direction={direction}>
      {compact ? null : pair('O', 'Open', candle.open)}
      {compact ? null : pair('H', 'High', candle.high)}
      {compact ? null : pair('L', 'Low', candle.low)}
      {pair('C', 'Close', candle.close)}
      <PriceChange change={compact ? undefined : change} percent={percent} precision={precision} size="sm" />
      {compact ? null : (
        <span className="k-legend__pair k-legend__pair--volume">
          <abbr title="Volume">Vol</abbr>
          <span className="num k-legend__num">{formatCompact(candle.volume)}</span>
        </span>
      )}
    </span>
  );
}

/**
 * HTML legends laid over the canvas, positioned from the engine's `layout` event: one block at the
 * top-left of the price pane (ticker, name, interval, venue, then the bar values and one row per
 * overlay indicator) and one row at the top-left of every indicator pane.
 *
 * Only the interactive parts take pointer input, so the chart underneath can still be panned
 * through the legend. On narrow plots the block starts collapsed to a single compact line; the
 * chevron expands it.
 */
export function ChartLegend() {
  const symbol = useChartStore((state) => state.symbol);
  const interval = useChartStore((state) => state.interval);
  const layout = useChartView((state) => state.layout);
  const indicators = useChartView((state) => state.indicators);
  const compares = useChartView((state) => state.compares);
  const [userCollapsed, setUserCollapsed] = useState<boolean | null>(null);

  const info = getSymbol(symbol);
  const precision = info?.pricePrecision ?? 2;
  const plotWidth = layout?.plotWidth ?? Number.POSITIVE_INFINITY;
  const narrow = plotWidth < COMPACT_PLOT_WIDTH;
  const collapsed = userCollapsed ?? narrow;
  const pricePane = layout?.panes[0];

  // Hidden pane indicators have no pane, so they are listed with the overlays.
  const mainRows = indicators.filter((indicator) => indicator.placement === 'overlay' || !indicator.instance.visible);
  const paneRows = indicators.filter((indicator) => indicator.placement === 'pane' && indicator.instance.visible);
  // The legend box bleeds EDGE px past its content on every side (see Legend.css), so it may span the plot.
  const maxInlineSize = Number.isFinite(plotWidth) ? Math.max(0, plotWidth) : undefined;

  return (
    <>
      {/* Physical offsets on purpose: they mirror the canvas geometry, which has no writing direction. */}
      <div
        className="k-legend"
        role="group"
        aria-label="Chart legend"
        data-collapsed={collapsed ? '' : undefined}
        style={{ top: (pricePane?.top ?? 0) + 6, left: EDGE, maxWidth: maxInlineSize, maxHeight: pricePane ? Math.max(0, pricePane.height - 12) : undefined }}
      >
        <div className="k-legend__head">
          <IconButton
            size="sm"
            className="k-legend__toggle"
            icon={collapsed ? 'chevron-down' : 'chevron-up'}
            label={collapsed ? 'Expand legend' : 'Collapse legend'}
            aria-expanded={!collapsed}
            onClick={() => setUserCollapsed(!collapsed)}
          />
          <span className="k-legend__title">
            {info ? <SymbolAvatar info={info} size={18} className="k-legend__avatar" /> : null}
            <span className="k-legend__symbol">
              {symbol}
              <SourceLogo symbol={symbol} />
            </span>
            {info ? <span className="k-legend__name">{info.name}</span> : null}
            <span className="k-legend__meta" title={barsLabel(interval)}>
              {interval}
            </span>
            {info ? <span className="k-legend__meta k-legend__venue">{info.exchange}</span> : null}
          </span>
          <BarValues symbol={symbol} interval={interval} precision={precision} compact={collapsed} />
          {collapsed && indicators.length > 0 ? (
            <span className="k-legend__count">
              {indicators.length} {indicators.length === 1 ? 'indicator' : 'indicators'}
            </span>
          ) : null}
        </div>
        {!collapsed && compares.length > 0 ? (
          <ul className="k-legend__rows" aria-label="Compared symbols">
            {compares.map((compare) => (
              <CompareLegendRow key={compare.symbol} compare={compare} />
            ))}
          </ul>
        ) : null}
        {!collapsed && mainRows.length > 0 ? (
          <ul className="k-legend__rows" aria-label="Indicators on the price pane">
            {mainRows.map((indicator) => (
              <IndicatorLegendRow key={indicator.instance.id} indicator={indicator} pricePrecision={precision} compactActions={narrow} />
            ))}
          </ul>
        ) : null}
      </div>
      {layout
        ? paneRows.map((indicator) => {
            const pane = layout.panes.find((entry) => entry.id === indicator.instance.id);
            if (!pane || pane.height < 24) return null;
            return (
              <div
                key={indicator.instance.id}
                className="k-legend k-legend--pane"
                role="group"
                aria-label={`${indicator.shortName} pane legend`}
                style={{ top: pane.top + 4, left: EDGE, maxWidth: maxInlineSize }}
              >
                <IndicatorLegendRow as="div" indicator={indicator} pricePrecision={precision} showActions={!collapsed} compactActions={narrow} />
              </div>
            );
          })
        : null}
    </>
  );
}
