import { useEffect } from 'react';
import type { RefObject } from 'react';
import { abandonReplay, exitReplay, startReplayAt, stepReplay, useReplayStore } from '../replay';
import type { ChartViewStore } from '../viewStore';

/** A press that moves further than this (CSS px) is a pan, not a click on a bar. */
const CLICK_SLOP = 5;

/**
 * Runs the replay for one chart: picks the starting bar from a click while selecting (Escape
 * cancels), reveals bars on a timer while playing, and ends the replay when the chart goes away.
 */
export function useReplay(store: ChartViewStore, hostRef: RefObject<HTMLDivElement | null>): void {
  const phase = useReplayStore((state) => state.phase);
  const playing = useReplayStore((state) => state.playing);
  const speed = useReplayStore((state) => state.speed);

  // The replay belongs to this chart.
  useEffect(() => () => abandonReplay(), []);

  // Selecting: a click on the plot starts the replay at the bar under the crosshair.
  useEffect(() => {
    const host = hostRef.current;
    if (phase !== 'select' || !host) return;
    let down: { x: number; y: number } | null = null;
    const onDown = (event: PointerEvent): void => {
      down = event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
    };
    const onUp = (event: PointerEvent): void => {
      if (!down) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      down = null;
      if (moved > CLICK_SLOP) return;
      const crosshair = store.getState().crosshair;
      if (crosshair) startReplayAt(crosshair.index);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') exitReplay();
    };
    host.addEventListener('pointerdown', onDown, { capture: true });
    host.addEventListener('pointerup', onUp, { capture: true });
    window.addEventListener('keydown', onKey);
    return () => {
      host.removeEventListener('pointerdown', onDown, { capture: true });
      host.removeEventListener('pointerup', onUp, { capture: true });
      window.removeEventListener('keydown', onKey);
    };
  }, [phase, hostRef, store]);

  // Playing: one bar per tick.
  useEffect(() => {
    if (phase !== 'active' || !playing) return;
    const timer = setInterval(() => {
      if (!stepReplay()) clearInterval(timer);
    }, 1000 / speed);
    return () => clearInterval(timer);
  }, [phase, playing, speed]);
}
