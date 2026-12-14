import type { CSSProperties, KeyboardEvent, Ref } from 'react';
import { SERIES_COLORS, SERIES_COLOR_NAMES } from '../palette';
import { cx } from './cx';
import { focusAndReveal } from './dom';
import { Icon } from './Icon';
import './ColorSwatchPicker.css';

/** Props for {@link ColorSwatchPicker}. */
export interface ColorSwatchPickerProps {
  /** Selected colour (hex, compared case-insensitively). */
  value: string;
  /** Called with the hex value of the swatch the user picked. */
  onChange: (color: string) => void;
  /** Swatches to offer. Default: `SERIES_COLORS` from src/palette.ts. */
  colors?: readonly string[];
  /** Accessible name of the group. Default 'Colour'. */
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** Swatch size: 'sm' 18px, 'md' 22px (both grow to the touch target on coarse pointers). Default 'md'. */
  size?: 'sm' | 'md';
  disabled?: boolean;
  className?: string;
  id?: string;
  ref?: Ref<HTMLDivElement>;
}

/** The accessible name of a palette colour ("Blue"), falling back to its hex value. */
export function colorName(color: string): string {
  return SERIES_COLOR_NAMES[color.toLowerCase()] ?? SERIES_COLOR_NAMES[color] ?? color;
}

/**
 * A row of colour swatches with radio-group semantics, for indicator and drawing colours.
 * Each swatch is named ("Blue", "Amber", ...). The selected swatch has a ring and a check mark, so
 * selection never depends on colour perception. Arrow keys move and select; Home/End jump.
 */
export function ColorSwatchPicker({
  value,
  onChange,
  colors = SERIES_COLORS,
  size = 'md',
  disabled = false,
  className,
  id,
  ref,
  'aria-label': ariaLabel = 'Colour',
  'aria-labelledby': ariaLabelledBy,
}: ColorSwatchPickerProps) {
  const selectedIndex = colors.findIndex((color) => color.toLowerCase() === value.toLowerCase());

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const forward = ['ArrowDown', rtl ? 'ArrowLeft' : 'ArrowRight'].includes(event.key);
    const backward = ['ArrowUp', rtl ? 'ArrowRight' : 'ArrowLeft'].includes(event.key);
    if (!forward && !backward && event.key !== 'Home' && event.key !== 'End') return;
    if (colors.length === 0 || disabled) return;
    event.preventDefault();
    let index: number;
    if (event.key === 'Home') index = 0;
    else if (event.key === 'End') index = colors.length - 1;
    else if (forward) index = selectedIndex === -1 ? 0 : (selectedIndex + 1) % colors.length;
    else index = selectedIndex === -1 ? colors.length - 1 : (selectedIndex - 1 + colors.length) % colors.length;
    const buttons = event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]');
    focusAndReveal(buttons[index]);
    if (index !== selectedIndex) onChange(colors[index]);
  };

  return (
    <div
      ref={ref}
      id={id}
      role="radiogroup"
      aria-label={ariaLabelledBy ? undefined : ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-disabled={disabled || undefined}
      className={cx('k-swatches', `k-swatches--${size}`, className)}
      onKeyDown={handleKeyDown}
    >
      {colors.map((color, index) => {
        const checked = index === selectedIndex;
        const tabbable = checked || (selectedIndex === -1 && index === 0);
        return (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={colorName(color)}
            title={colorName(color)}
            disabled={disabled}
            tabIndex={tabbable ? 0 : -1}
            className="k-swatches__swatch"
            style={{ '--k-swatch': color } as CSSProperties}
            onClick={() => {
              if (!checked) onChange(color);
            }}
          >
            {checked ? (
              <span className="k-swatches__check" aria-hidden="true">
                <Icon name="check" size={10} />
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
