import { useAccountStore } from '../../account';
import { Link } from '../../app/router';
import { CHART_TYPES, CHART_TYPE_LABELS } from '../../chart';
import { DRAWING_TYPES, VIEW_TOOL_TYPES } from '../../chart/drawings/types';
import { listDataSources } from '../../data';
import { INDICATOR_DEFS } from '../../indicators';
import { formatMoney } from '../../lib/format';
import { STARTING_CASH } from '../../store';
import { INTERVALS, INTERVAL_LABELS } from '../../types';
import { Icon } from '../../ui';
import { useStreamStates } from '../common/useDataSource';
import { LinkButton, PageShell } from '../pages/PageShell';
import { ChartPanel } from './ChartPanel';
import type { ChartPanelSymbol } from './ChartPanel';
import './home.css';

/**
 * The markets of the welcome page's chart. Bitcoin's perpetual comes first because it trades
 * around the clock and its prices are streamed: whenever someone arrives, it is moving.
 */
const HERO_SYMBOLS: readonly ChartPanelSymbol[] = [
  { symbol: 'BTC-PERP', tab: 'Bitcoin' },
  { symbol: 'AAPL', tab: 'Apple' },
  { symbol: 'EURUSD', tab: 'EUR/USD' },
  { symbol: 'SPX', tab: 'S&P 500' },
];

/** What an account keeps, in the order the sign-up asks for it. */
const REMEMBERED: readonly { term: string; detail: string }[] = [
  { term: 'Your look', detail: 'Dark or light, and green and red or the colour-blind-safe blue and orange for up and down.' },
  { term: 'Your markets', detail: 'US stocks, ETFs, indices, forex, crypto, perpetuals: pick what you follow and Kestrel builds your first watchlist from it.' },
  { term: 'Your starting chart', detail: 'The symbol, the timeframe and the chart type the workspace opens with.' },
];

function list(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** "Candles, Hollow candles and Line" as a sentence: only the first word and acronyms keep their capitals. */
function sentence(text: string): string {
  return text.charAt(0) + text.slice(1).replace(/\b[A-Z][a-z]+/g, (word) => word.toLowerCase());
}

/** The facts of the workspace, read from the code that implements them so they cannot go stale. */
function workspaceFacts(): { term: string; detail: string }[] {
  const tools = DRAWING_TYPES.length - VIEW_TOOL_TYPES.length;
  return [
    { term: 'Chart types', detail: `${sentence(list(CHART_TYPES.map((type) => CHART_TYPE_LABELS[type])))}.` },
    { term: 'Timeframes', detail: `${INTERVALS.length} bar sizes, from ${INTERVAL_LABELS[INTERVALS[0]]} to ${INTERVAL_LABELS[INTERVALS[INTERVALS.length - 1]]}.` },
    { term: 'Drawing tools', detail: `${tools} tools: trend lines and levels, Fibonacci retracements, patterns, shapes, notes and a measuring tool.` },
    { term: 'Indicators', detail: `${list(INDICATOR_DEFS.map((def) => def.shortName))}.` },
    { term: 'Price alerts', detail: 'Name a price and Kestrel tells you when a symbol crosses it, for as long as it is open in a tab.' },
    { term: 'Paper trading', detail: `A practice account of ${formatMoney(STARTING_CASH, 'USD', 0)} in pretend money, with market, limit and stop orders. No real money is involved.` },
    { term: 'Saved layouts', detail: 'Keep a chart with its indicators and drawings, and switch between the ones you saved.' },
  ];
}

/** The data providers as they are right now: which are streaming, which are fetched every few seconds. */
function Sources() {
  useStreamStates(); // re-render when a stream connects or stops
  return (
    <ul className="k-home__sources">
      {listDataSources().map((source) => (
        <li key={source.id}>
          <div className="k-home__source-head">
            <h3>{source.id === 'binance' ? 'Binance futures' : source.id === 'binance-spot' ? 'Binance spot' : source.name}</h3>
            <span className="k-home__fresh" data-kind={source.kind}>
              <Icon name={source.kind === 'live' ? 'check' : 'clock'} size={14} />
              {source.note}
            </span>
          </div>
          <p>{source.description}</p>
        </li>
      ))}
    </ul>
  );
}

/**
 * The home page for someone who is not signed in: what Kestrel is, shown with a chart of real
 * prices that is running as they read, and the way to an account or straight into the charts.
 * On a site without an account database the sign-up offers are left out.
 */
export function GuestHome() {
  const accounts = useAccountStore((state) => state.available);
  return (
    <PageShell className="k-home">
      <section className="k-hero">
        <div className="k-hero__pitch">
          <h1 className="k-hero__title">Every price on this page is real.</h1>
          <p className="k-hero__lede">
            Kestrel is a charting workspace for stocks, forex and crypto. Its prices come from Yahoo Finance and Binance, and each one says how fresh it is.
          </p>
          <div className="k-hero__actions">
            {accounts ? (
              <>
                <LinkButton to="signup" variant="primary" size="lg">
                  Create your account
                </LinkButton>
                <LinkButton to="charts" variant="ghost" size="lg" trailingIcon="arrow-right">
                  Try it without an account
                </LinkButton>
              </>
            ) : (
              <LinkButton to="charts" variant="primary" size="lg" trailingIcon="arrow-right">
                Open the charts
              </LinkButton>
            )}
          </div>
          {accounts ? <p className="k-hero__note">An account keeps your look, your markets and your starting chart.</p> : null}
        </div>
        <ChartPanel symbols={HERO_SYMBOLS} interval="15m" tabsLabel="Market" />
      </section>

      {accounts ? (
        <section className="k-home__section" aria-labelledby="home-account">
          <div className="k-home__intro">
            <h2 id="home-account">An account remembers three things</h2>
            <p>
              Signing up takes a name, an email address and a password. Then three short questions, and Kestrel opens the way you set it up, in any browser you log in from.
            </p>
            <LinkButton to="signup" variant="secondary">
              Create your account
            </LinkButton>
          </div>
          <div>
            <dl className="k-home__facts">
              {REMEMBERED.map((item) => (
                <div key={item.term}>
                  <dt>{item.term}</dt>
                  <dd>{item.detail}</dd>
                </div>
              ))}
            </dl>
            <p className="k-home__aside">
              Your watchlists, drawings, alerts and paper trades are not part of the account. They stay in the browser you made them in, with or without signing up.
            </p>
          </div>
        </section>
      ) : null}

      <section className="k-home__section" aria-labelledby="home-sources">
        <div className="k-home__intro">
          <h2 id="home-sources">Where the prices come from</h2>
          <p>Kestrel shows no made-up numbers. A price is called real-time only while its stream is delivering; otherwise the label says how old it can be.</p>
        </div>
        <Sources />
      </section>

      <section className="k-home__section" aria-labelledby="home-workspace">
        <div className="k-home__intro">
          <h2 id="home-workspace">What is in the workspace</h2>
          <p>One screen: the chart, a watchlist beside it and a paper trading panel under it.</p>
          <LinkButton to="charts" variant="secondary" trailingIcon="arrow-right">
            Open the charts
          </LinkButton>
        </div>
        <dl className="k-home__facts">
          {workspaceFacts().map((item) => (
            <div key={item.term}>
              <dt>{item.term}</dt>
              <dd>{item.detail}</dd>
            </div>
          ))}
        </dl>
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
