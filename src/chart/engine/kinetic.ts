/**
 * Light kinetic scrolling for touch pans. Pure: the engine feeds pointer samples in and steps the
 * decay from its animation frame.
 */

/** Samples older than this (ms) are ignored when estimating the release velocity. */
const SAMPLE_WINDOW_MS = 100;
/** Below this speed (px/ms) a release does not start a fling, and a running fling stops. */
export const MIN_FLING_VELOCITY = 0.15;
const STOP_VELOCITY = 0.02;
const MAX_VELOCITY = 3;
/** Exponential decay time constant in ms ("light" momentum: mostly spent within half a second). */
const DECAY_MS = 260;

/** Estimates horizontal pointer velocity from the most recent move samples. */
export class VelocityTracker {
  private times: number[] = [];
  private xs: number[] = [];

  /** Forget all samples (call at the start of a drag). */
  reset(): void {
    this.times.length = 0;
    this.xs.length = 0;
  }

  /** Record the pointer x at `time` (ms, monotonic). Keeps only a handful of recent samples. */
  add(time: number, x: number): void {
    this.times.push(time);
    this.xs.push(x);
    if (this.times.length > 8) {
      this.times.shift();
      this.xs.shift();
    }
  }

  /**
   * Velocity in px/ms at `now`, from the samples of the last 100 ms. Zero when the finger rested
   * before lifting, when there are too few samples, or when it is too slow to be a fling.
   * Clamped to a sane maximum.
   */
  velocity(now: number): number {
    const n = this.times.length;
    if (n < 2) return 0;
    const lastT = this.times[n - 1];
    if (now - lastT > SAMPLE_WINDOW_MS) return 0;
    let first = n - 1;
    while (first > 0 && lastT - this.times[first - 1] <= SAMPLE_WINDOW_MS) first--;
    const dt = lastT - this.times[first];
    if (!(dt > 0)) return 0;
    const v = (this.xs[n - 1] - this.xs[first]) / dt;
    if (Math.abs(v) < MIN_FLING_VELOCITY) return 0;
    return Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, v));
  }
}

/** Result of advancing a fling by one frame. */
export interface KineticStep {
  /** Pixels to scroll this frame. */
  dx: number;
  /** Velocity after the frame; 0 once the fling has died out. */
  velocity: number;
}

/**
 * Advance a fling by `dt` ms with exponential decay. The distance is the exact integral of the
 * decaying velocity, so the motion is frame-rate independent.
 */
export function kineticStep(velocity: number, dt: number): KineticStep {
  if (!(dt > 0) || !Number.isFinite(velocity) || velocity === 0) return { dx: 0, velocity: dt > 0 ? 0 : velocity };
  const decay = Math.exp(-dt / DECAY_MS);
  const dx = velocity * DECAY_MS * (1 - decay);
  const next = velocity * decay;
  return { dx, velocity: Math.abs(next) < STOP_VELOCITY ? 0 : next };
}
