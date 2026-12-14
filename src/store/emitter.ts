/**
 * A minimal typed event emitter for store-level notifications (fills, order events) that are
 * events rather than state, so that the UI can toast them.
 */

/** Reports an error thrown by a listener without interrupting the emitter or its other listeners. */
export function reportListenerError(error: unknown): void {
  const report: unknown = (globalThis as { reportError?: unknown }).reportError;
  if (typeof report === 'function') {
    try {
      (report as (error: unknown) => void)(error);
      return;
    } catch {
      // Fall through to console.error below.
    }
  }
  console.error(error);
}

/** A set of listeners for one event type. */
export interface Emitter<T> {
  /** Adds a listener and returns a function that removes it. Removing twice is harmless. */
  subscribe(listener: (event: T) => void): () => void;
  /**
   * Calls every listener registered at the time of the call, in subscription order. A listener
   * that throws does not stop the others; its error is reported via `reportListenerError`.
   */
  emit(event: T): void;
  /** Removes every listener. */
  clear(): void;
}

/** Creates an emitter. */
export function createEmitter<T>(): Emitter<T> {
  const listeners = new Set<(event: T) => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(event) {
      for (const listener of Array.from(listeners)) {
        try {
          listener(event);
        } catch (error) {
          reportListenerError(error);
        }
      }
    },
    clear() {
      listeners.clear();
    },
  };
}
