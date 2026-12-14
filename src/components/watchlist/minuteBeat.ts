/**
 * A shared one-minute heartbeat for slow-moving watchlist data (sparklines). One timer serves
 * every subscriber and stops when nobody listens, so a hundred rows do not mean a hundred timers.
 */
import { useSyncExternalStore } from 'react';

const BEAT_MS = 60_000;

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let beat = 0;

function pulse(): void {
  beat += 1;
  for (const listener of Array.from(listeners)) listener();
}

function onVisibilityChange(): void {
  // Timers are throttled in background tabs; catch up as soon as the tab is shown again.
  if (typeof document !== 'undefined' && !document.hidden) pulse();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (timer === null) {
    timer = setInterval(pulse, BEAT_MS);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityChange);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0 || timer === null) return;
    clearInterval(timer);
    timer = null;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}

function getBeat(): number {
  return beat;
}

/** Hook: a counter that increases about once a minute. Use it as a dependency for slow refreshes. */
export function useMinuteBeat(): number {
  return useSyncExternalStore(subscribe, getBeat, getBeat);
}
