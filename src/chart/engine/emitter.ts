/** Typed event hub for ChartEvents. */
import type { ChartEvents } from '../types';

type HandlerSets = { [K in keyof ChartEvents]: Set<ChartEvents[K]> };

function rethrowLater(error: unknown): void {
  // Surface listener errors without letting them break the engine's frame.
  setTimeout(() => {
    throw error;
  }, 0);
}

/**
 * Listener registry behind `ChartApi.on`. One instance per chart; emitting is synchronous and a
 * listener that throws never prevents the remaining listeners (or the engine's frame) from running.
 */
export class Emitter {
  private readonly sets: HandlerSets = {
    layout: new Set(),
    crosshair: new Set(),
    visibleRange: new Set(),
    needHistory: new Set(),
    drawingsChange: new Set(),
    drawingSelect: new Set(),
    toolDone: new Set(),
    zoomArea: new Set(),
  };

  /** Subscribe. Returns a function that removes exactly this subscription (safe to call twice). */
  on<K extends keyof ChartEvents>(event: K, handler: ChartEvents[K]): () => void {
    const set = this.sets[event] as Set<ChartEvents[K]> | undefined;
    if (!set) return () => undefined;
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  /** True when at least one listener is registered for `event`. */
  has(event: keyof ChartEvents): boolean {
    return this.sets[event].size > 0;
  }

  /**
   * Call every listener of `event`. Listeners added during the call are not called this time;
   * listeners removed during the call are skipped. A throwing listener does not stop the others;
   * its error is re-thrown asynchronously.
   */
  emit<K extends keyof ChartEvents>(event: K, ...args: Parameters<ChartEvents[K]>): void {
    const set = this.sets[event];
    if (set.size === 0) return;
    for (const handler of Array.from(set)) {
      // Skip listeners removed by an earlier listener in this same emit (including clear()).
      if (!set.has(handler)) continue;
      try {
        (handler as (...a: Parameters<ChartEvents[K]>) => void)(...args);
      } catch (error) {
        rethrowLater(error);
      }
    }
  }

  /** Drop every listener (used by destroy). */
  clear(): void {
    for (const key of Object.keys(this.sets) as (keyof ChartEvents)[]) this.sets[key].clear();
  }
}
