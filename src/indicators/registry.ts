/**
 * The indicator registry: every available indicator, in the order the picker shows them.
 */
import type { IndicatorDef, IndicatorType } from './types';
import type { IndicatorModule } from './params';
import { smaIndicator, emaIndicator, wmaIndicator } from './movingAverages';
import { bollingerIndicator } from './bollinger';
import { vwapIndicator } from './vwap';
import { rsiIndicator } from './rsi';
import { macdIndicator } from './macd';
import { stochasticIndicator } from './stochastic';
import { atrIndicator } from './atr';

/** Registry entries including their internal cross-parameter rules. Overlays first, then panes. */
export const INDICATOR_MODULES: readonly IndicatorModule[] = [
  smaIndicator,
  emaIndicator,
  wmaIndicator,
  bollingerIndicator,
  vwapIndicator,
  rsiIndicator,
  macdIndicator,
  stochasticIndicator,
  atrIndicator,
];

/** Every indicator definition in display order (overlays first, then pane indicators). */
export const INDICATOR_DEFS: readonly IndicatorDef[] = INDICATOR_MODULES;

const MODULES_BY_TYPE: ReadonlyMap<string, IndicatorModule> = new Map(
  INDICATOR_MODULES.map((module) => [module.type, module]),
);

/** Type guard for values read from untrusted places such as a saved layout. */
export function isIndicatorType(value: unknown): value is IndicatorType {
  return typeof value === 'string' && MODULES_BY_TYPE.has(value);
}

/** Registry entry with its cross-parameter rule, or `undefined` for an unknown type. */
export function findIndicatorModule(type: unknown): IndicatorModule | undefined {
  return typeof type === 'string' ? MODULES_BY_TYPE.get(type) : undefined;
}

/** The definition for `type`, or `undefined` when the type is not registered. Never throws. */
export function findIndicatorDef(type: unknown): IndicatorDef | undefined {
  return findIndicatorModule(type);
}

/**
 * The definition for a known indicator type. Throws a RangeError for an unregistered type, which
 * can only happen with data that bypassed the type system; use `findIndicatorDef` or
 * `isIndicatorType` when handling untrusted input.
 */
export function getIndicatorDef(type: IndicatorType): IndicatorDef {
  const def = findIndicatorModule(type);
  if (!def) throw new RangeError(`Unknown indicator type: ${String(type)}`);
  return def;
}
