/**
 * Indicator contracts shared by the indicator library, the stores, the chart engine and the UI.
 *
 * The library is registry-driven: each indicator declares its parameters and returns generic
 * plots, so the chart engine and the settings dialog never special-case an indicator type.
 */
import type { Candle } from '../types';

export type IndicatorType = 'sma' | 'ema' | 'wma' | 'bb' | 'vwap' | 'rsi' | 'macd' | 'stoch' | 'atr';

/** Which candle field a calculation reads. */
export type PriceSource = 'close' | 'open' | 'high' | 'low' | 'hl2' | 'hlc3' | 'ohlc4';

export const PRICE_SOURCES: readonly PriceSource[] = ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4'];

export type IndicatorParamValue = number | PriceSource;

export interface IndicatorParamDef {
  key: string;
  label: string;
  kind: 'int' | 'float' | 'source';
  default: IndicatorParamValue;
  min?: number;
  max?: number;
  step?: number;
}

/** A configured indicator on a chart. Serialisable; stored in chart state and saved layouts. */
export interface IndicatorInstance {
  /** Unique within a chart. */
  id: string;
  type: IndicatorType;
  params: Record<string, IndicatorParamValue>;
  /** One CSS colour per plot colour slot (see IndicatorDef.colorSlots). */
  colors: string[];
  visible: boolean;
}

export type PlotStyle = 'line' | 'dashed' | 'histogram';

export interface IndicatorPlot {
  /** Stable key within the indicator, e.g. 'macd', 'signal', 'hist'. */
  key: string;
  /** Short legend label, e.g. 'Signal'. */
  label: string;
  style: PlotStyle;
  /** Index into IndicatorInstance.colors. */
  colorSlot: number;
  /**
   * One entry per input candle, aligned by index. `null` where the value is undefined
   * (warm-up period or insufficient data). Never NaN/Infinity.
   */
  values: (number | null)[];
  /**
   * For histograms only: when true, bars are tinted with the chart's up/down colours by sign
   * (value >= 0 up, < 0 down) instead of the colour slot.
   */
  signColored?: boolean;
}

export interface IndicatorGuide {
  value: number;
  label?: string;
}

/** A translucent fill between two plots (e.g. Bollinger band interior). */
export interface IndicatorFill {
  /** Plot keys. */
  from: string;
  to: string;
  colorSlot: number;
  /** 0..1 */
  opacity: number;
}

export interface IndicatorResult {
  plots: IndicatorPlot[];
  /** Horizontal reference lines (RSI 30/70, MACD 0). Pane indicators only. */
  guides?: IndicatorGuide[];
  fills?: IndicatorFill[];
  /** Fixed value range for the pane (RSI/Stochastic: 0..100). Omit to auto-scale. */
  fixedRange?: { min: number; max: number };
  /** Decimals for axis/legend values. Omit to use the symbol's price precision. */
  precision?: number;
}

export interface IndicatorDef {
  type: IndicatorType;
  /** Full name, e.g. 'Relative Strength Index'. */
  name: string;
  /** Legend name, e.g. 'RSI'. */
  shortName: string;
  /** One sentence, plain language, for the picker. */
  description: string;
  /** 'overlay' draws on the price pane; 'pane' gets its own pane under the price pane. */
  placement: 'overlay' | 'pane';
  category: 'Trend' | 'Momentum' | 'Volatility' | 'Volume';
  params: IndicatorParamDef[];
  /** Labels for each colour slot, e.g. ['MACD', 'Signal']. Length = number of colours. */
  colorSlots: string[];
  /**
   * Pure. Must not mutate `candles`. Must return plots whose `values.length === candles.length`,
   * and must tolerate empty input and inputs shorter than the look-back period.
   */
  compute(candles: readonly Candle[], params: Record<string, IndicatorParamValue>): IndicatorResult;
}
