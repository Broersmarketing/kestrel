import { useState } from 'react';
import type { HTMLAttributes, Ref } from 'react';
import { cx } from './cx';
import { parseNumber } from './numberMath';
import './PriceChange.css';

/** Props for {@link FlashValue}. */
export interface FlashValueProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  /** The formatted number to display, e.g. '1,234.50'. */
  value: string;
  /**
   * The number used to decide the flash direction. Defaults to parsing `value` (thousands
   * separators and the typographic minus are understood). Pass it when `value` is not a plain
   * number, e.g. '$1.2K'.
   */
  numeric?: number | null;
  /** Switch the flash off (the value still renders). */
  disabled?: boolean;
  ref?: Ref<HTMLSpanElement>;
}

interface FlashState {
  numeric: number | null;
  direction: 'up' | 'down' | null;
  phase: 'a' | 'b';
}

/**
 * Renders a numeric string and briefly tints its background with the up or down colour when the
 * number rises or falls. Only the background animates, so there is no layout shift; nothing
 * flashes on first render, when the number is unchanged, or under reduced motion. The flash is
 * decorative: pair it with a PriceChange so direction is also available as text.
 */
export function FlashValue({ value, numeric, disabled = false, className, ref, ...rest }: FlashValueProps) {
  const current = numeric !== undefined ? numeric : parseNumber(value);
  const [state, setState] = useState<FlashState>({ numeric: current, direction: null, phase: 'a' });

  // Derived state: compare with the previously rendered number.
  if (!Object.is(state.numeric, current)) {
    const comparable = state.numeric !== null && current !== null && Number.isFinite(current);
    const direction = comparable ? (current > (state.numeric as number) ? 'up' : 'down') : null;
    setState({ numeric: current, direction, phase: state.phase === 'a' ? 'b' : 'a' });
  }

  const flash = !disabled && state.direction ? `k-flash--${state.direction}-${state.phase}` : null;
  return (
    <span ref={ref} className={cx('k-flash', 'num', flash, className)} data-flash={disabled ? undefined : (state.direction ?? undefined)} {...rest}>
      {value}
    </span>
  );
}
