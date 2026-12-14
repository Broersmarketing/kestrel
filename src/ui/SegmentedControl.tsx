import type { KeyboardEvent, ReactNode, Ref } from 'react';
import { cx } from './cx';
import { focusAndReveal } from './dom';
import { Icon } from './Icon';
import type { IconName } from './icons';
import './SegmentedControl.css';

/** Accent used for a selected segment: 'up' / 'down' are for buy/sell and long/short choices. */
export type SegmentTone = 'neutral' | 'up' | 'down';

/** One choice in a {@link SegmentedControl}. */
export interface SegmentOption<T extends string = string> {
  value: T;
  /** Visible content. */
  label: ReactNode;
  /** Leading icon. */
  icon?: IconName;
  /** Colour of the segment while selected. Default 'neutral'. */
  tone?: SegmentTone;
  disabled?: boolean;
  /** Accessible name when the label is not self-explanatory (e.g. '1m' -> '1 minute'). */
  ariaLabel?: string;
}

/** Props for {@link SegmentedControl}. */
export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentOption<T>[];
  /**
   * The selected value. If it matches no option nothing is selected; the first enabled option is
   * then the Tab stop (also when the selected option is disabled).
   */
  value: T;
  /** Called when the user picks a different option. */
  onChange: (value: T) => void;
  /** Accessible name of the group. Provide this or `aria-labelledby`. */
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** 'sm' is a compact toolbar size; 'md' matches `--control-h`. Default 'md'. */
  size?: 'sm' | 'md';
  /** Stretch across the container with equal-width segments. */
  fullWidth?: boolean;
  /** Disable the whole control. */
  disabled?: boolean;
  className?: string;
  id?: string;
  ref?: Ref<HTMLDivElement>;
}

/**
 * A compact single-choice control (intervals, Buy/Sell, order type) with radio-group semantics.
 * One segment is in the Tab order (roving tabindex); arrow keys move to the next enabled option
 * and select it, wrapping at the ends; Home and End jump to the first and last option.
 */
export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  size = 'md',
  fullWidth = false,
  disabled = false,
  className,
  id,
  ref,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}: SegmentedControlProps<T>) {
  // A disabled button cannot take focus, so a selected-but-disabled option cannot be the Tab stop.
  const hasFocusableSelection = options.some((option) => option.value === value && !option.disabled);
  const firstEnabled = options.find((option) => !option.disabled);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const forward = ['ArrowDown', rtl ? 'ArrowLeft' : 'ArrowRight'];
    const backward = ['ArrowUp', rtl ? 'ArrowRight' : 'ArrowLeft'];
    const isForward = forward.includes(event.key);
    const isBackward = backward.includes(event.key);
    if (!isForward && !isBackward && event.key !== 'Home' && event.key !== 'End') return;
    const enabled = options.filter((option) => !option.disabled);
    if (enabled.length === 0 || disabled) return;
    event.preventDefault();
    const current = enabled.findIndex((option) => option.value === value);
    let index: number;
    if (event.key === 'Home') index = 0;
    else if (event.key === 'End') index = enabled.length - 1;
    else if (isForward) index = current === -1 ? 0 : (current + 1) % enabled.length;
    else index = current === -1 ? enabled.length - 1 : (current - 1 + enabled.length) % enabled.length;
    const next = enabled[index];
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'));
    focusAndReveal(buttons.find((button) => button.dataset.value === next.value));
    if (next.value !== value) onChange(next.value);
  };

  return (
    <div
      ref={ref}
      id={id}
      role="radiogroup"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-disabled={disabled || undefined}
      className={cx('k-segmented', `k-segmented--${size}`, fullWidth && 'k-segmented--full', className)}
      onKeyDown={handleKeyDown}
    >
      {options.map((option) => {
        const checked = option.value === value;
        const tabbable = hasFocusableSelection ? checked : option === firstEnabled;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={option.ariaLabel}
            data-value={option.value}
            disabled={disabled || option.disabled}
            tabIndex={tabbable ? 0 : -1}
            className={cx('k-segmented__option', `k-segmented__option--${option.tone ?? 'neutral'}`)}
            onClick={() => {
              if (!checked) onChange(option.value);
            }}
          >
            {option.icon ? <Icon name={option.icon} size={size === 'sm' ? 14 : 16} /> : null}
            <span className="k-segmented__label">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
