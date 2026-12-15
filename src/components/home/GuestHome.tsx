import { useState } from 'react';
import type { CSSProperties } from 'react';
import { MARKETS, useAccountStore } from '../../account';
import { Link } from '../../app/router';
import { CHART_TYPES, CHART_TYPE_LABELS } from '../../chart';
import type { ChartType } from '../../chart';
import { DRAWING_TYPES, VIEW_TOOL_TYPES } from '../../chart/drawings/types';
import { getSymbol, listDataSources } from '../../data';
import { INDICATOR_DEFS } from '../../indicators';
import { formatMoney } from '../../lib/format';
import { STARTING_CASH } from '../../store';
import { INTERVALS, INTERVAL_LABELS } from '../../types';
import type { Interval } from '../../types';
import { Icon, SegmentedControl } from '../../ui';
import { LookFields } from '../account/PreferenceFields';
import { barsLabel } from '../chart/lib/labels';
import { useStreamStates } from '../common/useDataSource';
import { LinkButton, PageShell } from '../pages/PageShell';
import { ChartPanel, SourceNote } from './ChartPanel';
import type { ChartPanelSymbol } from './ChartPanel';
import { LiveChart } from './LiveChart';
import { TickerTape } from './TickerTape';
import { useReveal } from './useReveal';
import './home.css';

/**
 * The markets of the first screen's chart. Bitcoin's perpetual comes first because it trades
 * around the clock and its prices are streamed: whenever someone arrives, it is moving.
 */
const HERO_SYMBOLS: readonly ChartPanelSymbol[] = [
  { symbol: 'BTC-PERP', tab: 'Bitcoin' },
  { symbol: 'AAPL', tab: 'Apple' },
  { symbol: 'EURUSD', tab: 'EUR/USD' },
  { symbol: 'SPX', tab: 'S&P 500' },
];

/** The ticker tape: a few of every kind of market Kestrel charts. */
const TAPE_SYMBOLS: readonly string[] = ['BTC-PERP', 'ETH-PERP', 'SOL-PERP', 'AAPL', 'NVDA', 'MSFT', 'TSLA', 'SPY', 'SPX', 'NDX', 'EURUSD', 'GBPUSD', 'USDJPY', 'BTCUSD'];

/** The symbol of the chart you can restyle further down: an index, so it always has a long history. */
const PLAYGROUND_SYMBOL = 'SPX';

/**
 * A chart to play with: the real chart of one symbol, with the workspace's chart types and
 * timeframes as its only controls. It shows what those two settings do better than a list can.
 */
function ChartPlayground() {
  const [chartType, setChartType] = useState<ChartType>('area');
  const [interval, setBars] = useState<Interval>('1D');
  const info = getSymbol(PLAYGROUND_SYMBOL);
  if (!info) return null;
  return (
    <article className="k-bento__cell k-bento__cell--chart" style={{ '--i': 0 } as CSSProperties}>
      <header className="k-play__head">
        <div>
          <h3>
            {CHART_TYPES.length} chart types, {INTERVALS.length} timeframes
          </h3>
          <p>
            {info.name}, {barsLabel(interval)}. Change either and the chart follows.
          </p>
        </div>
        <SourceNote symbol={info.symbol} />
      </header>
      <div className="k-play__controls">
        <SegmentedControl
          aria-label="Chart type"
          size="sm"
          value={chartType}
          onChange={setChartType}
          options={CHART_TYPES.map((type) => ({ value: type, label: CHART_TYPE_LABELS[type] }))}
        />
        <SegmentedControl
          aria-label="Timeframe"
          size="sm"
          value={interval}
          onChange={setBars}
          options={INTERVALS.map((value) => ({ value, label: value, ariaLabel: INTERVAL_LABELS[value] }))}
        />
      </div>
      <div className="k-play__chart">
        <LiveChart symbol={info.symbol} interval={interval} chartType={chartType} label={`${info.name}, ${barsLabel(interval)}`} />
      </div>
    </article>
  );
}

/** What the workspace holds, as tiles. Every number is read from the code that implements it. */
function Workspace() {
  const ref = useReveal<HTMLElement>();
  const tools = DRAWING_TYPES.length - VIEW_TOOL_TYPES.length;
  return (
    <section ref={ref} className="k-home__section" aria-labelledby="home-workspace">
      <header className="k-home__head">
        <h2 id="home-workspace">What is in the workspace</h2>
        <p>One screen: the chart, a watchlist beside it and a paper trading panel under it.</p>
      </header>
      <div className="k-bento">
        <ChartPlayground />
        <article className="k-bento__cell k-bento__cell--accent" style={{ '--i': 1 } as CSSProperties}>
          <p className="k-bento__figure num">{tools}</p>
          <h3>Drawing tools</h3>
          <p>Trend lines and levels, Fibonacci retracements, patterns, shapes and notes, anchored to time and price.</p>
        </article>
        <article className="k-bento__cell" style={{ '--i': 2 } as CSSProperties}>
          <p className="k-bento__figure num">{formatMoney(STARTING_CASH, 'USD', 0)}</p>
          <h3>Paper trading</h3>
          <p>A practice account in pretend money, with market, limit and stop orders. No real money is involved.</p>
        </article>
        <article className="k-bento__cell k-bento__cell--wide" style={{ '--i': 3 } as CSSProperties}>
          <h3>{INDICATOR_DEFS.length} indicators</h3>
          <ul className="k-bento__chips" aria-label="Indicators">
            {INDICATOR_DEFS.map((def) => (
              <li key={def.type} title={def.name}>
                {def.shortName}
              </li>
            ))}
          </ul>
          <p>Overlays on the price and studies in their own panes, each with its own settings and colours.</p>
        </article>
        <article className="k-bento__cell" style={{ '--i': 4 } as CSSProperties}>
          <Icon name="alarm-plus" size={22} className="k-bento__icon" />
          <h3>Price alerts</h3>
          <p>Name a price and Kestrel tells you when a symbol crosses it, while it is open in a tab.</p>
        </article>
        <article className="k-bento__cell" style={{ '--i': 5 } as CSSProperties}>
          <Icon name="layers" size={22} className="k-bento__icon" />
          <h3>Saved layouts</h3>
          <p>Keep a chart with its indicators and drawings, and switch between the ones you saved.</p>
        </article>
      </div>
    </section>
  );
}

/** The data providers as they are right now: which are streaming, which are fetched every few seconds. */
function Sources() {
  const ref = useReveal<HTMLElement>();
  useStreamStates(); // re-render when a stream connects or stops
  return (
    <section ref={ref} className="k-home__section" aria-labelledby="home-sources">
      <header className="k-home__head">
        <h2 id="home-sources">Where the prices come from</h2>
        <p>Kestrel shows no made-up numbers. A price is called real-time only while its stream is delivering; otherwise the label says how old it can be.</p>
      </header>
      <ul className="k-sources">
        {listDataSources().map((source, index) => (
          <li key={source.id} style={{ '--i': index } as CSSProperties}>
            <h3>{source.id === 'binance' ? 'Binance futures' : source.id === 'binance-spot' ? 'Binance spot' : source.name}</h3>
            <p>{source.description}</p>
            <span className="k-sources__fresh" data-kind={source.kind}>
              <Icon name={source.kind === 'live' ? 'check' : 'clock'} size={14} />
              {source.note}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * What an account keeps, with the first of the three to try on the spot: the look controls are
 * the real ones, so choosing changes the page being read.
 */
function AccountPitch() {
  const ref = useReveal<HTMLElement>();
  return (
    <section ref={ref} className="k-home__section k-pitch" aria-labelledby="home-account">
      <div className="k-pitch__copy">
        <h2 id="home-account">An account remembers how you like it</h2>
        <p>Sign up with a name, an email address and a password. Your look, your markets and your starting chart follow you to any browser.</p>
        <LinkButton to="signup" variant="primary" size="lg">
          Create account
        </LinkButton>
        <p className="k-pitch__aside">Watchlists, drawings, alerts and paper trades stay in the browser you made them in, with or without an account.</p>
      </div>
      <div className="k-pitch__card">
        <section aria-labelledby="pitch-look">
          <h3 id="pitch-look">Your look</h3>
          <p>Try it: this changes the page you are reading.</p>
          <LookFields />
        </section>
        <section aria-labelledby="pitch-markets">
          <h3 id="pitch-markets">Your markets</h3>
          <p>Pick what you follow and Kestrel builds your first watchlist from it.</p>
          <ul className="k-bento__chips" aria-label="Markets to choose from">
            {MARKETS.map((market) => (
              <li key={market.id}>{market.label}</li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="pitch-chart">
          <h3 id="pitch-chart">Your starting chart</h3>
          <p>The symbol, the timeframe and the chart type the workspace opens with.</p>
        </section>
      </div>
    </section>
  );
}

/**
 * The home page for someone who is not signed in: what Kestrel is, shown with a chart of real
 * prices that is running as they read, and the way to an account or straight into the charts.
 * On a site without an account database the sign-up offers are left out.
 */
export function GuestHome() {
  const accounts = useAccountStore((state) => state.available);
  const closing = useReveal<HTMLElement>();
  const actions = accounts ? (
    <>
      <LinkButton to="signup" variant="primary" size="lg">
        Create account
      </LinkButton>
      <LinkButton to="charts" variant="ghost" size="lg" trailingIcon="arrow-right">
        Try without an account
      </LinkButton>
    </>
  ) : (
    <LinkButton to="charts" variant="primary" size="lg" trailingIcon="arrow-right">
      Open the charts
    </LinkButton>
  );

  return (
    <PageShell className="k-home">
      <section className="k-hero">
        <h1 className="k-hero__title">Every price on this page is real.</h1>
        <div className="k-hero__row">
          <p className="k-hero__lede">Charts for stocks, forex and crypto. Prices come from Yahoo Finance and Binance, and each says how fresh it is.</p>
          <div className="k-hero__actions">{actions}</div>
        </div>
        <ChartPanel className="k-hero__stage" symbols={HERO_SYMBOLS} interval="15m" tabsLabel="Market" />
      </section>

      <TickerTape symbols={TAPE_SYMBOLS} />

      <Workspace />
      <Sources />
      {accounts ? <AccountPitch /> : null}

      <section ref={closing} className="k-closing" aria-labelledby="home-closing">
        <h2 id="home-closing">Start with a real chart.</h2>
        <div className="k-hero__actions">{actions}</div>
      </section>

      <footer className="k-home__footer">
        <p>Kestrel is a tool for looking at markets. Nothing in it is investment advice.</p>
        <nav aria-label="More">
          <Link to="privacy">Privacy</Link>
          {accounts ? <Link to="login">Log in</Link> : null}
        </nav>
      </footer>
    </PageShell>
  );
}
