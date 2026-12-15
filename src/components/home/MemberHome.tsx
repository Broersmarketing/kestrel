import { memo } from 'react';
import { MARKETS, useAccountStore } from '../../account';
import { Link } from '../../app/router';
import { dataSourcesOf, getSymbol } from '../../data';
import { formatMoney, formatMoneySigned, formatPercent, formatPrice } from '../../lib/format';
import { selectActiveList, useAccountSummary, useChartStore, useQuote, useTradingStore, useWatchlistStore } from '../../store';
import type { SymbolInfo } from '../../types';
import { FlashValue, PriceChange, Select, Skeleton, priceDirection } from '../../ui';
import { Sparkline } from '../watchlist/Sparkline';
import { useNow } from '../chart/hooks/useNow';
import { summariseSources } from '../common/sourceLabels';
import { SymbolAvatar } from '../common/SymbolAvatar';
import { useStreamStates } from '../common/useDataSource';
import { ConfirmEmailNotice } from '../account/ConfirmEmailNotice';
import { LinkButton, PageShell } from '../pages/PageShell';
import { ChartPanel, openInCharts } from './ChartPanel';
import './home.css';

/** Rows of the watchlist shown on the home page; the rest are a click away in the charts. */
const MAX_ROWS = 10;
/** Recent symbols offered as tabs of the chart. */
const MAX_TABS = 4;

/** "Good morning", "Good afternoon" or "Good evening", by the clock of this device. */
export function greeting(now: number): string {
  const hour = new Date(now).getHours();
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 18) return 'Good afternoon';
  return 'Good evening';
}

const DAY_FORMAT = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

/** One symbol of the watchlist: a button that charts it. Follows its own quote. */
const WatchRow = memo(function WatchRow({ info }: { info: SymbolInfo }) {
  const quote = useQuote(info.symbol);
  return (
    <li>
      <button type="button" className="k-watch__row" onClick={() => openInCharts(info.symbol)}>
        <SymbolAvatar info={info} size={28} />
        <span className="k-watch__name">
          <strong>{info.symbol}</strong>
          <span>{info.name}</span>
        </span>
        {quote ? (
          <>
            <Sparkline symbol={info.symbol} direction={priceDirection(quote.changePct)} className="k-watch__spark" />
            <span className="k-watch__price">
              <FlashValue value={formatPrice(quote.price, info.pricePrecision)} numeric={quote.price} />
              <PriceChange percent={quote.changePct} size="sm" data-direction={priceDirection(quote.changePct)} />
            </span>
          </>
        ) : (
          <Skeleton width={72} height={16} />
        )}
      </button>
    </li>
  );
});

/** The active watchlist with its prices, and a way to switch lists. */
function Watchlist() {
  const lists = useWatchlistStore((state) => state.lists);
  const active = useWatchlistStore(selectActiveList);
  const setActiveList = useWatchlistStore((state) => state.setActiveList);
  useStreamStates(); // the source note below changes when a stream connects or stops
  const infos = active.symbols.map((symbol) => getSymbol(symbol)).filter((info): info is SymbolInfo => info !== undefined);
  const shown = infos.slice(0, MAX_ROWS);
  const more = infos.length - shown.length;

  return (
    <section className="k-tile k-watch" aria-labelledby="home-watchlist">
      <header className="k-watch__head">
        <h2 id="home-watchlist">Watchlist</h2>
        <Select
          label="Watchlist to show"
          hideLabel
          size="sm"
          fullWidth={false}
          value={active.id}
          onValueChange={setActiveList}
          options={lists.map((list) => ({ value: list.id, label: list.name }))}
        />
      </header>
      {shown.length > 0 ? (
        <ul className="k-watch__list">
          {shown.map((info) => (
            <WatchRow key={info.symbol} info={info} />
          ))}
        </ul>
      ) : (
        <p className="k-watch__empty">
          “{active.name}” has no symbols yet. Add some from the watchlist in the <Link to="charts">charts</Link>.
        </p>
      )}
      <footer className="k-watch__foot">
        {more > 0 ? <span>and {more} more in the charts</span> : null}
        {shown.length > 0 ? <span>{summariseSources(dataSourcesOf(shown.map((info) => info.symbol))).label}</span> : null}
      </footer>
    </section>
  );
}

/** The paper account at the latest prices. */
function PaperAccount() {
  const summary = useAccountSummary();
  const positions = useTradingStore((state) => Object.keys(state.positions).length);
  const pnl = priceDirection(summary.unrealizedPnl);
  const total = priceDirection(summary.returnPct);
  return (
    <section className="k-tile k-paper" aria-labelledby="home-paper">
      <header className="k-paper__head">
        <h2 id="home-paper">Paper account</h2>
        <p>Pretend money, for practice. {positions === 0 ? 'No open positions.' : positions === 1 ? 'One open position.' : `${positions} open positions.`}</p>
      </header>
      <dl className="k-paper__figures">
        <div>
          <dt>Equity</dt>
          <dd className="num">{formatMoney(summary.equity)}</dd>
        </div>
        <div>
          <dt>Cash</dt>
          <dd className="num">{formatMoney(summary.cash)}</dd>
        </div>
        <div>
          <dt>Open profit or loss</dt>
          <dd className="num" data-direction={pnl}>
            {formatMoneySigned(summary.unrealizedPnl)}
          </dd>
        </div>
        <div>
          <dt>Return since the start</dt>
          <dd className="num" data-direction={total}>
            {formatPercent(summary.returnPct)}
          </dd>
        </div>
      </dl>
    </section>
  );
}

/** The markets the account says it follows, with the way to change them. */
function FollowedMarkets() {
  const user = useAccountStore((state) => state.user);
  if (!user) return null;
  const followed = MARKETS.filter((market) => user.preferences.markets.includes(market.id));
  return (
    <section className="k-tile k-followed" aria-labelledby="home-markets">
      <h2 id="home-markets">Markets you follow</h2>
      {followed.length > 0 ? (
        <ul>
          {followed.map((market) => (
            <li key={market.id}>{market.label}</li>
          ))}
        </ul>
      ) : (
        <p>You have not picked any yet.</p>
      )}
      <Link to="account">{followed.length > 0 ? 'Change your preferences' : 'Pick your markets'}</Link>
    </section>
  );
}

/**
 * The home page of someone who is signed in: a greeting, the chart they left off at (with their
 * recent symbols as tabs), their watchlist with its prices, the paper account and the markets
 * they follow. Everything on it leads into the charts.
 */
export function MemberHome() {
  const user = useAccountStore((state) => state.user);
  const expectedName = useAccountStore((state) => state.expectedName);
  const symbol = useChartStore((state) => state.symbol);
  const recent = useChartStore((state) => state.recentSymbols);
  const interval = useChartStore((state) => state.interval);
  const chartType = useChartStore((state) => state.chartType);
  const now = useNow(60_000);
  const name = user?.name ?? expectedName;
  const tabs = [symbol, ...recent.filter((entry) => entry !== symbol)].filter((entry) => getSymbol(entry) !== undefined).slice(0, MAX_TABS);

  return (
    <PageShell className="k-home k-home--member">
      <header className="k-member__head">
        <div>
          <h1>{name ? `${greeting(now)}, ${name}` : greeting(now)}</h1>
          <p className="k-page__lede">{DAY_FORMAT.format(now)}. This is where you left off.</p>
        </div>
        <LinkButton to="charts" variant="primary" size="lg" trailingIcon="arrow-right">
          Open the charts
        </LinkButton>
      </header>
      <ConfirmEmailNotice className="k-member__notice" />
      <div className="k-member__grid">
        <ChartPanel className="k-member__chart" symbols={tabs.map((entry) => ({ symbol: entry }))} interval={interval} chartType={chartType} tabsLabel="Recent symbols" />
        <Watchlist />
      </div>
      <div className="k-member__row">
        <PaperAccount />
        <FollowedMarkets />
      </div>
    </PageShell>
  );
}
