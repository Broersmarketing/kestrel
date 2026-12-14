/**
 * Tiny numeric helpers shared by the chart engine. Pure.
 */

/** Constrain `value` to [min, max]. If `min > max` the result is `min`. NaN passes through as `min`. */
export function clamp(value: number, min: number, max: number): number {
  if (!(value >= min)) return min;
  return value > max ? max : value;
}

/**
 * Round a CSS-pixel coordinate to the nearest device pixel so filled rectangles have crisp edges.
 * `dpr` is the device pixel ratio the canvas is scaled by.
 */
export function alignFill(value: number, dpr: number): number {
  return Math.round(value * dpr) / dpr;
}

/** Width in device pixels of a line that should look one CSS pixel wide (never less than 1). */
export function hairlineDevicePx(dpr: number): number {
  return Math.max(1, Math.round(dpr));
}

/**
 * Centre coordinate (CSS px) for a crisp one-CSS-pixel stroke at `value`: odd device widths are
 * centred on a half device pixel, even widths on a whole one.
 */
export function alignStroke(value: number, dpr: number): number {
  const w = hairlineDevicePx(dpr);
  return w % 2 === 1 ? (Math.floor(value * dpr) + 0.5) / dpr : Math.round(value * dpr) / dpr;
}
