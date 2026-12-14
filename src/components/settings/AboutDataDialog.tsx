import { useEffect, useState } from 'react';
import { DATA_SOURCES, getDataStatus, isMarketOpen, listDataSources } from '../../data';
import { useStreamLive } from '../common/useDataSource';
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
  useStreamLive();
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
 * Explains, in plain language, where Kestrel's numbers come from: Yahoo Finance (polled and
 * possibly delayed) for most symbols and Binance (streamed in real time, or polled every few
 * seconds while the stream is not connected) for crypto perpetuals; what the sources do not provide; the regular trading hours (exchange and local
 * time); and that paper trading uses pretend money. Opened from the data-source badge and the
 * settings menu.
 */
export function AboutDataDialog() {
  const open = useShellStore((state) => state.aboutOpen);
  const setOpen = useShellStore((state) => state.setAboutOpen);
  const close = (): void => setOpen(false);
  // The lead paragraphs describe each source as it is right now: Binance's changes with its stream.
  const streamLive = useStreamLive();
  const [yahoo, binance] = listDataSources();
  const pollSeconds = Math.round(DATA_SOURCES.yahoo.refreshMs / 1000);
  const perpSeconds = Math.round(DATA_SOURCES.binance.refreshMs / 1000);
  return (
    <Dialog
      open={open}
      onClose={close}
      title="About the market data"
      description="Prices are real market data: delayed from Yahoo Finance, and from Binance for crypto perpetuals, streamed in real time while the stream is connected."
      footer={
        <Button variant="primary" onClick={close} data-autofocus="">
          Got it
        </Button>
      }
    >
      <div className="k-about">
        {[yahoo, binance].map((source) => (
          <p key={source.id} className="k-about__lead">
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
            Stocks, ETFs, currency pairs, spot crypto and indices: every price, volume and chart bar is requested from Yahoo Finance. Kestrel asks again about every{' '}
            {pollSeconds} seconds for the symbols on screen, and only while this tab is visible. Yahoo itself delays some markets, often by 15 minutes, so a price here can
            be several minutes behind the exchange.
          </p>
          <p>
            Crypto perpetuals (tickers ending in -PERP): prices, chart bars, mark price and funding are requested from Binance’s public futures data for its USDT-margined
            contracts, straight from your browser. Kestrel opens Binance’s market-data stream for the contracts on screen, and while it is connected their prices and
            chart bars update as trades happen, several times a second, and mark price and funding every second. That is when the label reads “real-time”.{' '}
            {streamLive ? 'The stream is connected right now.' : 'The stream is not connected right now.'}
          </p>
          <p>
            Whenever the stream cannot be opened or stops delivering, Kestrel falls back to asking Binance about every {perpSeconds} seconds per contract, the label
            changes to “{DATA_SOURCES.binance.note}”, and the number you see can be a few seconds old. It keeps trying to reconnect. The stream is closed while this tab
            is in the background.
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
            <li>Binance does not serve every country. Where it is unavailable, perpetuals show an error while everything else keeps working.</li>
            <li>Regular trading hours only: pre-market and after-hours trades are not charted.</li>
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
        </section>
      </div>
    </Dialog>
  );
}
