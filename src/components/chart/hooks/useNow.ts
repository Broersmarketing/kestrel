import { useEffect, useState } from 'react';

/**
 * The current time, refreshed every `intervalMs` and at `wakeAt` (the moment something is known to
 * change, e.g. a session opening), so copy such as "opens in 2h 15m" stays right without ticking
 * every second. The timer is paused while the tab is hidden and catches up when it returns.
 */
export function useNow(intervalMs: number, wakeAt?: number | null): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const update = (): void => setNow(Date.now());
    const interval = window.setInterval(update, Math.max(1000, intervalMs));
    const onVisibilityChange = (): void => {
      if (!document.hidden) update();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [intervalMs]);

  useEffect(() => {
    if (wakeAt === null || wakeAt === undefined) return;
    const delay = wakeAt - Date.now();
    // Longer waits are covered by the interval; setTimeout also cannot hold more than ~24.8 days.
    if (delay < 0 || delay > 3_600_000) return;
    const timer = window.setTimeout(() => setNow(Date.now()), delay + 50);
    return () => window.clearTimeout(timer);
  }, [wakeAt]);

  return now;
}
