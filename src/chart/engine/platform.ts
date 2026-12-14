/**
 * Thin, defensive wrappers around browser facilities the engine uses, so the engine also runs
 * where some of them are missing (jsdom, old browsers) and tests can stub the globals.
 */

/** Monotonic time in ms (falls back to Date.now()). */
export function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

/** Current device pixel ratio, limited to 0 < dpr <= 4; 1 when unknown. */
export function readDevicePixelRatio(): number {
  const d = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
  return typeof d === 'number' && Number.isFinite(d) && d > 0 ? Math.min(d, 4) : 1;
}

/** 2D context of a canvas, or null when the environment has no canvas support. Never throws. */
export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  try {
    return canvas.getContext('2d') ?? null;
  } catch {
    return null;
  }
}

/** requestAnimationFrame with a timer fallback. The global is looked up on every call. */
export function requestFrame(callback: () => void): number {
  if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(callback);
  return setTimeout(callback, 16) as unknown as number;
}

/** Cancel a handle returned by requestFrame. */
export function cancelFrame(handle: number): void {
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(handle);
  else clearTimeout(handle);
}

/** True when the user asked the system to minimise motion. False when it cannot be determined. */
export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
  } catch {
    return false;
  }
}

/**
 * Call `onChange` the next time the device pixel ratio changes (browser zoom, moving the window
 * to another monitor). One-shot: watch again from the callback to keep listening. Returns a
 * function that cancels the watch; it is a no-op when media queries are unavailable.
 */
export function watchDevicePixelRatio(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  let query: MediaQueryList | undefined;
  try {
    query = window.matchMedia(`(resolution: ${readDevicePixelRatio()}dppx)`);
  } catch {
    return () => undefined;
  }
  if (!query || typeof query.addEventListener !== 'function') return () => undefined;
  const target = query;
  let active = true;
  const listener = (): void => {
    if (!active) return;
    active = false;
    target.removeEventListener('change', listener);
    onChange();
  };
  target.addEventListener('change', listener);
  return () => {
    if (!active) return;
    active = false;
    target.removeEventListener('change', listener);
  };
}
