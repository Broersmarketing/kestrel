import { useEffect, useState } from 'react';
import { DATA_SOURCES, YAHOO_DELAYED, getDataStatus, isMarketOpen, listDataSources } from '../../data';
import { useStreamLive, useStreamStates } from '../common/useDataSource';
import { formatClock } from '../../lib/format';
import { Badge, Button, Dialog, Icon } from '../../ui';
import { useShellStore } from '../common/shellStore';
import { useDataStatus } from '../common/useDataStatus';
import { describeSessions, localZoneLabel } from './sessions';
import './settings.css';

const STATUS_REFRESH_MS = 15_000;

function SessionList() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), STATUS_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  const zone = localZoneLabel(now);
  return (
    <ul className="k-about__sessions" aria-label="Regular trading hours">
      {describeSessions(now).map((session) => {
        const open = isMarketOpen(session.id, now);
        return (
          <li key={session.id} className="k-about__session">
            <div className="k-about__session-head">
              <span className="k-about__market">{session.market}</span>
              <Badge tone={open ? 'info' : 'neutral'} dot>
                {session.id === 'crypto' ? 'Always open' : open ? 'In regular hours' : 'Outside regular hours'}
              </Badge>
            </div>
            {session.id === 'crypto' ? null : (
              <dl className="k-about__hours">
                <div>
                  <dt>New York time</dt>
                  <dd className="num">{session.exchange}</dd>
                </div>
                <div>
                  <dt>Your time ({zone})</dt>
                  <dd className="num">{session.local}</dd>
                </div>
              </dl>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** One line per source that has been asked for data: connected, or why not. */
function SourceStatus() {
  // Subscribes to every source: the combined status changes whenever any single one does.
  useDataStatus();
  useStreamStates();
  const asked = listDataSources()
    .map((source) => ({ source, status: getDataStatus(source.id) }))
    .filter((entry) => entry.status.state !== 'idle');
  if (asked.length === 0) return null;
  return (
    <>
      {asked.map(({ source, status }) => {
        const last = status.lastSuccessAt === null ? null : formatClock(status.lastSuccessAt);
        return status.state === 'error' ? (
          <p key={source.id} className="k-about__status k-about__status--offline" role="status">
            <Icon name="warning" size={14} />
            <span>
              {status.message ?? `${source.name} cannot be reached.`} Its prices on screen are not updating
              {last ? `; the last successful update was at ${last}.` : '.'}
            </span>
          </p>
        ) : (
          <p key={source.id} className="k-about__status">
            <Icon name="check" size={14} />
            <span>
              {source.name}: {source.kind === 'live' ? 'stream connected, prices arriving in real time' : 'connected'}. Last update received at {last}.
            </span>
          </p>
        );
      })}
    </>
  );
}

/**
 * Explains, in plain language, where Kestrel's numbers come from: Yahoo Finance for stocks, ETFs,
 * currencies, coins in dollars and indices (US markets streamed in real time, or polled while the
 * stream is not connected; exchanges outside the US delayed), and Binance for its spot pairs and
 * its crypto perpetuals (streamed in real time, or polled every few seconds while a stream is not
 * connected); what the sources do not provide; the regular trading hours (exchange and local
 * time); and that paper trading uses pretend money. Opened from the data-source badge and the
 * settings menu.
 */
export function AboutDataDialog() {
  const open = useShellStore((state) => state.aboutOpen);
  const setOpen = useShellStore((state) => state.setAboutOpen);
  const close = (): void => setOpen(false);
  // The lead paragraphs describe each source as it is right now: Binance's change with its streams.
  const streamLive = useStreamLive('binance');
  const spotLive = useStreamLive('binance-spot');
  const yahooLive = useStreamLive('yahoo');
  const sources = [...listDataSources(), YAHOO_DELAYED];
  const pollSeconds = Math.round(DATA_SOURCES.yahoo.refreshMs / 1000);
  const perpSeconds = Math.round(DATA_SOURCES.binance.refreshMs / 1000);
  return (
    <Dialog
      open={open}
      onClose={close}
      title="About the market data"
      description="Prices are real market data: from Yahoo Finance for stocks, ETFs, currencies and indices (US markets in real time while its stream is connected, other exchanges delayed), and from Binance for its spot pairs and crypto perpetuals, streamed in real time while its streams are connected."
      footer={
        <Button variant="primary" onClick={close} data-autofocus="">
          Got it
        </Button>
      }
    >
      <div className="k-about">
        {sources.map((source) => (
          <p key={source.label} className="k-about__lead">
            <Icon name={source.kind === 'live' ? 'check' : 'clock'} size={16} className="k-about__lead-icon" />
            <span>
              <strong>{source.label}.</strong> {source.description}
            </span>
          </p>
        ))}
        <SourceStatus />

        <section aria-labelledby="k-about-how">
          <h3 id="k-about-how" className="k-about__heading">
            Where the numbers come from
          </h3>
          <p>
            US stocks and ETFs (every one listed on Nasdaq, NYSE, NYSE American, NYSE Arca and Cboe), US indices, currency pairs and eight coins in US dollars (tickers
            such as BTCUSD): chart bars, volumes and the previous close are requested from Yahoo Finance, about every {pollSeconds} seconds for the symbols on screen. Kestrel
            also opens Yahoo Finance’s price stream for the symbols on screen, and while it is connected their prices update as they trade during regular hours. A
            symbol’s label reads “real-time” once the stream has delivered a price for that symbol.{' '}
            {yahooLive ? 'The Yahoo Finance stream is connected right now.' : 'The Yahoo Finance stream is not connected right now.'} Until then, and whenever it is
            not connected, prices are only as fresh as the last request, at most {pollSeconds} seconds old, and the label says “{DATA_SOURCES.yahoo.note}”. Pre-market and
            after-hours prices are left out, as they are on the chart. The logos of companies and funds come from Parqet’s logo service (assets.parqet.com),
            which learns the tickers of the logos shown; a ticker it has no logo for keeps its letter. Two indices are the exception: Yahoo Finance only has the Russell 2000 and the VIX 15
            minutes late, so they are always labelled “delayed”.
          </p>
          <p>
            Shares and funds on exchanges outside the US (Amsterdam, Frankfurt, London, Paris, Tokyo, Hong Kong, Toronto and others): search for a ticker or a name, such
            as ASML.AS or “Toyota”, and Kestrel asks Yahoo Finance for matching listings. Yahoo Finance only has their prices with a delay set by each exchange, usually
            15 minutes or more, so they are always labelled “delayed”. The ones you chart or add to a watchlist are remembered in this browser. They trade in their own
            currency (EUR, GBp for British pence, JPY, …) and follow their exchange’s hours.
          </p>
          <p>
            Binance spot pairs (tickers ending in USDT, such as BTCUSDT): prices and chart bars are requested from Binance’s public spot market data, straight from
            your browser, for every coin Binance trades against USDT. Kestrel opens Binance’s spot stream for the pairs on screen, and while it is connected their
            prices and chart bars update as trades happen, about every two seconds, and the label reads “real-time”.{' '}
            {spotLive ? 'The spot stream is connected right now.' : 'The spot stream is not connected right now.'} The spot and futures streams are separate
            connections: one can be live while the other is not.
          </p>
          <p>
            Crypto perpetuals (tickers ending in -PERP): prices, chart bars, mark price and funding are requested from Binance’s public futures data for its USDT-margined
            contracts, straight from your browser. Kestrel opens Binance’s market-data stream for the contracts on screen, and while it is connected their prices and
            chart bars update as trades happen, several times a second, and mark price and funding every second. That is when the label reads “real-time”. The market
            activity of the charted contract (turnover, open interest, long/short splits, taker volume, funding history) comes from Binance’s published statistics,
            refreshed every 10 seconds to every 5 minutes depending on the figure.{' '}
            {streamLive ? 'The futures stream is connected right now.' : 'The futures stream is not connected right now.'}
          </p>
          <p>
            Whenever a stream cannot be opened or stops delivering, Kestrel falls back to asking Binance about every {perpSeconds} seconds per pair or contract, the label
            changes to “{DATA_SOURCES.binance.note}”, and the number you see can be a few seconds old. It keeps trying to reconnect. The stream is closed while this tab
            is in the background. The coin logos (in the symbol search, the watchlist and the chart) are loaded from Binance’s image server as well.
          </p>
          <p>
            Nothing is made up to fill gaps. If the source cannot be reached you see a notice and the last numbers received, or an empty state, never invented values.
          </p>
        </section>

        <section aria-labelledby="k-about-limits">
          <h3 id="k-about-limits" className="k-about__heading">
            Limits of these sources
          </h3>
          <ul className="k-about__list">
            <li>No bid and ask prices: only the last traded price is shown.</li>
            <li>No market capitalisation.</li>
            <li>
              Yahoo Finance has limited intraday history: about 30 days of 1-minute bars, 60 days of 5- and 15-minute bars and two years of hourly bars. Daily and weekly
              bars go back to the start of trading.
            </li>
            <li>
              Perpetuals follow Binance’s contract, not the spot price: a perpetual can trade slightly above or below the coin itself. Their day runs from midnight to
              midnight UTC, so “previous close” is the price at the last UTC midnight, and volume is counted in coins. History goes back to the contract’s listing on
              Binance.
            </li>
            <li>
              Binance spot pairs also run from midnight to midnight UTC and are priced in USDT, a dollar-pegged stablecoin, so they can differ slightly from the same coin
              in US dollars from Yahoo Finance. Tokenized stocks Binance lists on spot are not included.
            </li>
            <li>Binance does not serve every country. Where it is unavailable, its pairs and perpetuals show an error while everything else keeps working.</li>
            <li>Regular trading hours only: pre-market and after-hours trades are not charted.</li>
            <li>
              Exchanges outside the US are delayed, usually by 15 minutes or more, and only the exchanges Kestrel lists can be searched (regional German exchanges and
              over-the-counter markets, for example, are not).
            </li>
            <li>
              Currency pairs: Yahoo’s daily bars carry an unreliable closing price, so each completed daily bar closes at the next day’s opening price instead. In a market
              that trades around the clock these are the same price, except across the weekend.
            </li>
          </ul>
        </section>

        <section aria-labelledby="k-about-sessions">
          <h3 id="k-about-sessions" className="k-about__heading">
            Regular trading hours
          </h3>
          <p>
            Exchange holidays and early closes are not in this calendar. The open or closed status shown next to a price comes from the price data itself, so it stays
            correct on holidays.
          </p>
          <SessionList />
          <p>Exchanges outside the US follow their own hours in their own time zone. The details panel of each of their symbols shows them.</p>
        </section>

        <section aria-labelledby="k-about-paper">
          <h3 id="k-about-paper" className="k-about__heading">
            Paper trading
          </h3>
          <p>
            The trading panel uses pretend money. Paper orders fill at the last price shown here, nothing is sent to a broker or an exchange, and no real money can be made
            or lost. Your watchlists, layouts and paper account are stored only in this browser.
          </p>
          <p>
            Perpetuals are paper-traded like any other symbol: without leverage, without funding payments and without liquidation, and with 1 USDT counted as 1 US dollar.
            Results on a real futures account would differ.
          </p>
          <p>
            The paper account counts every price as US dollars, so shares and funds abroad that trade in another currency can be charted but not paper-traded. Where the
            same company is also listed in the US, the order ticket offers that listing instead.
          </p>
        </section>
      </div>
    </Dialog>
  );
}
