import { useState } from 'react';
import { getSymbol } from '../../data';
import { navigate } from '../../app/router';
import { formatPrice } from '../../lib/format';
import { useChartStore, useQuote } from '../../store';
import type { Interval } from '../../types';
import type { ChartType } from '../../chart';
import { Button, FlashValue, Icon, PriceChange, SegmentedControl, Skeleton, cx } from '../../ui';
import { SymbolAvatar } from '../common/SymbolAvatar';
import { barsLabel } from '../chart/lib/labels';
import { useDataSource } from '../common/useDataSource';
import { LiveChart } from './LiveChart';
import './ChartPanel.css';

/** One symbol a {@link ChartPanel} can show. */
export interface ChartPanelSymbol {
  symbol: string;
  /** The tab's text. Default: the ticker. */
  tab?: string;
}

/** Props for {@link ChartPanel}. */
export interface ChartPanelProps {
  /** The symbols offered as tabs; the first is shown to begin with. One symbol shows no tabs. */
  symbols: readonly ChartPanelSymbol[];
  interval: Interval;
  chartType?: ChartType;
  /** Accessible name of the tab row. */
  tabsLabel?: string;
  className?: string;
}

/** Charts `symbol` in the workspace and goes there. */
export function openInCharts(symbol: string): void {
  useChartStore.getState().setSymbol(symbol);
  navigate('charts');
}

/** Where a symbol's prices come from and how fresh they are right now, as words with an icon. */
export function SourceNote({ symbol }: { symbol: string }) {
  const source = useDataSource(symbol);
  return (
    <span className="k-chart-panel__source" data-kind={source.kind} title={source.description}>
      <Icon name={source.kind === 'live' ? 'check' : 'clock'} size={14} />
      {source.label}
    </span>
  );
}

/**
 * A chart of real prices with the last price above it: the home pages' way of showing a market.
 * With several symbols it has a tab per symbol. The price, the change on the day and the note on
 * the data source are those of the workspace, and a button charts the symbol there.
 */
export function ChartPanel({ symbols, interval, chartType, tabsLabel = 'Symbol', className }: ChartPanelProps) {
  const [chosen, setChosen] = useState(symbols[0]?.symbol ?? '');
  // The offered symbols can change (another recent symbol, other preferences): fall back to the first.
  const symbol = symbols.some((entry) => entry.symbol === chosen) ? chosen : (symbols[0]?.symbol ?? '');
  const info = getSymbol(symbol);
  const quote = useQuote(symbol);
  if (!info) return null;

  return (
    <section className={cx('k-chart-panel', className)} aria-label={`${info.name} chart`}>
      <header className="k-chart-panel__head">
        {symbols.length > 1 ? (
          <SegmentedControl
            aria-label={tabsLabel}
            size="sm"
            value={symbol}
            onChange={setChosen}
            options={symbols.map((entry) => ({ value: entry.symbol, label: entry.tab ?? entry.symbol }))}
          />
        ) : null}
        <SourceNote symbol={symbol} />
      </header>
      <div className="k-chart-panel__quote">
        <SymbolAvatar info={info} size={36} />
        <div className="k-chart-panel__name">
          <strong>{info.symbol}</strong>
          <span>{info.name}</span>
        </div>
        <div className="k-chart-panel__price" aria-live="off">
          {quote ? (
            <>
              <FlashValue className="k-chart-panel__last" value={formatPrice(quote.price, info.pricePrecision)} numeric={quote.price} />
              <span className="k-chart-panel__day">
                <PriceChange change={quote.change} percent={quote.changePct} precision={info.pricePrecision} />
                <span className="k-chart-panel__session">{quote.marketOpen ? 'today' : 'market closed'}</span>
              </span>
            </>
          ) : (
            <Skeleton width={120} height={28} />
          )}
        </div>
      </div>
      <div className="k-chart-panel__chart">
        <LiveChart symbol={symbol} interval={interval} chartType={chartType} label={`${info.symbol}, ${barsLabel(interval)}`} />
      </div>
      <footer className="k-chart-panel__foot">
        <span className="k-chart-panel__bars">{barsLabel(interval)}</span>
        <Button variant="ghost" size="sm" trailingIcon="arrow-right" onClick={() => openInCharts(symbol)}>
          Open {info.symbol} in the charts
        </Button>
      </footer>
    </section>
  );
}
