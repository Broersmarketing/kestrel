/**
 * Creating and labelling indicator instances.
 */
import type { IndicatorInstance, IndicatorType } from './types';
import { SERIES_COLORS } from '../palette';
import { uid } from '../lib/id';
import { formatQty } from '../lib/format';
import { defaultParams, sanitizeParams } from './compute';
import { findIndicatorDef, getIndicatorDef } from './registry';
import { PRICE_SOURCE_LABELS, isPriceSource } from './source';

/**
 * Picks `count` colours from SERIES_COLORS for a new indicator.
 *
 * Each slot takes the palette colour used least by `existing` instances (ties go to the earlier
 * palette entry), so unused colours are chosen first and, once the palette is exhausted, the
 * rarest colour is reused. Colours within one result are distinct as long as `count` does not
 * exceed the palette size. Comparison with existing colours ignores case; colours outside the
 * palette are ignored. Returns `[]` for a count of zero or less.
 */
export function pickSeriesColors(count: number, existing: readonly IndicatorInstance[] = []): string[] {
  const size = SERIES_COLORS.length;
  const usage = new Array<number>(size).fill(0);
  const indexByColor = new Map<string, number>();
  SERIES_COLORS.forEach((color, index) => indexByColor.set(color.toLowerCase(), index));
  for (const instance of existing) {
    const colors: unknown = instance?.colors;
    if (!Array.isArray(colors)) continue;
    for (const color of colors) {
      const index = typeof color === 'string' ? indexByColor.get(color.trim().toLowerCase()) : undefined;
      if (index !== undefined) usage[index] += 1;
    }
  }
  const picked: string[] = [];
  const taken = new Array<boolean>(size).fill(false);
  let takenCount = 0;
  for (let slot = 0; slot < count; slot++) {
    if (takenCount === size) {
      taken.fill(false);
      takenCount = 0;
    }
    let best = -1;
    for (let i = 0; i < size; i++) {
      if (!taken[i] && (best === -1 || usage[i] < usage[best])) best = i;
    }
    taken[best] = true;
    takenCount += 1;
    usage[best] += 1;
    picked.push(SERIES_COLORS[best]);
  }
  return picked;
}

/**
 * Creates a new instance of `type` with default parameters, `visible: true`, one colour per
 * colour slot (see `pickSeriesColors`) and an id from `uid('ind')` that is guaranteed not to
 * collide with any id in `existing`. `existing` is not mutated; the caller appends the result.
 * Throws a RangeError only if `type` is not a registered indicator type.
 */
export function createIndicatorInstance(
  type: IndicatorType,
  existing: readonly IndicatorInstance[] = [],
): IndicatorInstance {
  const def = getIndicatorDef(type);
  const usedIds = new Set(existing.map((instance) => instance.id));
  let id = uid('ind');
  while (usedIds.has(id)) id = uid('ind');
  return {
    id,
    type: def.type,
    params: defaultParams(def.type),
    colors: pickSeriesColors(def.colorSlots.length, existing),
    visible: true,
  };
}

/**
 * Compact legend label: the short name followed by the numeric parameters in definition order,
 * e.g. 'EMA 20', 'BB 20 2', 'MACD 12 26 9', 'Stoch 14 3 3', 'VWAP'. The price source is appended
 * only when it is not the close, e.g. 'SMA 50 HL2'. Parameters are sanitised first, so the label
 * always shows the values the calculation actually uses. Fractional values show at most two
 * decimals. An unknown indicator type yields its raw type string.
 */
export function formatIndicatorLabel(instance: IndicatorInstance): string {
  const def = findIndicatorDef(instance.type);
  if (!def) return String(instance.type);
  const params = sanitizeParams(def.type, instance.params);
  const parts: string[] = [def.shortName];
  let sourceLabel = '';
  for (const param of def.params) {
    const value = params[param.key];
    if (param.kind === 'source') {
      if (isPriceSource(value) && value !== 'close') sourceLabel = PRICE_SOURCE_LABELS[value];
    } else if (typeof value === 'number') {
      parts.push(Number.isInteger(value) ? String(value) : formatQty(value, 2));
    }
  }
  if (sourceLabel) parts.push(sourceLabel);
  return parts.join(' ');
}
