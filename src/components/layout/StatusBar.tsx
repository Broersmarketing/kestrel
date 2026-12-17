import { useEffect, useState } from 'react';
import { getDataStatus, listDataSources } from '../../data';
import { formatClock, localTimeZoneLabel } from '../../lib/format';
import { Icon, VisuallyHidden } from '../../ui';
import { sourceNames } from '../common/sourceLabels';
import { useStreamStates } from '../common/useDataSource';
import { useDataStatus } from '../common/useDataStatus';
import './StatusBar.css';

/** After this long without a successful request (hidden tab, idle app) the last update time is shown. */
const STALE_AFTER_MS = 120_000;

function Clock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer = 0;
    const schedule = (): void => {
      // Tick just after each wall-clock second so the display never skips or repeats one.
      timer = window.setTimeout(() => {
        setNow(Date.now());
        schedule();
      }, 1000 - (Date.now() % 1000) + 4);
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <span className="k-statusbar__clock">
      <Icon name="clock" size={12} />
      <VisuallyHidden>Local time </VisuallyHidden>
      <time className="num" dateTime={new Date(now).toISOString()}>
        {formatClock(now)}
      </time>
      <span className="k-statusbar__zone">{localTimeZoneLabel(now)}</span>
    </span>
  );
}

/** Updates once a minute, for "updated N min ago" style text. */
function useMinuteTick(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function SourceNotice() {
  // The combined status changes whenever any source's does, so reading each source below stays current.
  const status = useDataStatus();
  const now = useMinuteTick();
  // Each Binance entry below says "real-time stream" only while its stream is delivering.
  useStreamStates();
  const sources = listDataSources();
  const anyLive = sources.some((source) => source.kind === 'live');
  if (status.state === 'error') {
    const asked = sources.filter((source) => getDataStatus(source.id).state !== 'idle');
    const failing = asked.filter((source) => getDataStatus(source.id).state === 'error');
    // Name the source only when another one is still delivering prices.
    const partial = failing.length > 0 && failing.length < asked.length;
    const failedStatus = partial ? getDataStatus(failing[0].id) : status;
    const since = failedStatus.lastSuccessAt === null ? '' : ` Last update ${formatClock(failedStatus.lastSuccessAt)}.`;
    return (
      <span className="k-statusbar__notice k-statusbar__notice--offline" role="status">
        <Icon name="warning" size={12} />
        <span>
          <strong>{partial ? `${sourceNames(failing)} prices are not updating.` : 'Prices are not updating.'}</strong>{' '}
          {failedStatus.message ?? 'The data source cannot be reached.'}
          {since}
        </span>
      </span>
    );
  }
  const stale = status.lastSuccessAt !== null && now - status.lastSuccessAt > STALE_AFTER_MS;
  return (
    <span className="k-statusbar__notice">
      <Icon name="info" size={12} />
      <span>
        {sources.map((source, index) => (
          <span key={source.id}>
            {index > 0 ? ' · ' : ''}
            <strong>{source.name}</strong>{' '}
            {source.kind === 'live' ? 'real-time stream' : `${source.kind === 'delayed' ? 'delayed, ' : ''}polled every ${Math.round(source.refreshMs / 1000)} s`}
          </span>
        ))}
        {anyLive ? '' : ' – not real-time'}
        {stale && status.lastSuccessAt !== null ? ` · last update ${formatClock(status.lastSuccessAt)}` : ''}
      </span>
    </span>
  );
}

/**
 * The thin footer of the desktop and tablet workspace: the persistent data-source notice (every
 * source and how it is updated: polled, or streamed in real time while a stream is delivering; a
 * warning while one cannot be reached) and the local clock
 * with its time-zone label.
 */
export function StatusBar() {
  return (
    <footer className="k-statusbar">
      <SourceNotice />
      <Clock />
    </footer>
  );
}
