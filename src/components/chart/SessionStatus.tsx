import { getSymbol, isMarketOpen, nextSessionChange } from '../../data';
import { formatDuration } from '../../lib/format';
import { useNow } from './hooks/useNow';

/** Props for {@link SessionStatus}. */
export interface SessionStatusProps {
  symbol: string;
}

/**
 * Whether the charted symbol's market is open, as a dot plus text (never colour alone),
 * with the time to the next change: "Open · closes in 3h 12m", "Closed · opens in 2h 15m", or
 * "Open 24/7" for sessions that never close.
 */
export function SessionStatus({ symbol }: SessionStatusProps) {
  const session = getSymbol(symbol)?.session;
  const coarseNow = useNow(30_000);
  const change = session ? nextSessionChange(session, coarseNow) : null;
  const now = useNow(30_000, change?.at ?? null);
  if (!session) return null;

  const open = isMarketOpen(session, now);
  const next = nextSessionChange(session, now);
  const detail = next ? `${next.opens ? 'opens' : 'closes'} in ${formatDuration(next.at - now)}` : null;

  return (
    <span className="k-session" data-open={open ? '' : undefined}>
      <span className="k-session__dot" aria-hidden="true" />
      <span className="k-session__state">{next ? (open ? 'Open' : 'Closed') : 'Open 24/7'}</span>
      {detail ? <span className="k-session__detail">· {detail}</span> : null}
    </span>
  );
}
