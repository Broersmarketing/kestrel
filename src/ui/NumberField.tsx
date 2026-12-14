import { useEffect, useInsertionEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FocusEvent, KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode, Ref } from 'react';
import { cx } from './cx';
import { mergeRefs } from './dom';
import { Field, fieldDescribedBy } from './Field';
import type { FieldLabelProps } from './Field';
import { useControllableState } from './hooks/useControllableState';
import { useEvent } from './hooks/useEvent';
import { useId } from './hooks/useId';
import { Icon } from './Icon';
import { formatNumber, normalizeNumber, parseNumber, stepNumber } from './numberMath';

const HOLD_DELAY_MS = 400;
const HOLD_INTERVAL_MS = 60;
const TYPEABLE = /^[\d.,\s+\-−]*$/;

/** Props for {@link NumberField}. */
export interface NumberFieldProps extends FieldLabelProps {
  /** Controlled value; null means empty. */
  value?: number | null;
  /** Initial value when uncontrolled. Default null (empty). */
  defaultValue?: number | null;
  /**
   * Called with the parsed number, or null when the field is emptied. While the user is typing the
   * number is reported as typed (it may be outside `[min, max]` or have extra decimals); it is
   * rounded and clamped on blur, Enter and when stepping, and reported again if that changed it.
   */
  onChange?: (value: number | null) => void;
  min?: number;
  max?: number;
  /** Amount added or removed by the steppers and arrow keys. Default 1. */
  step?: number;
  /** Decimal places the value is rounded to and displayed with. Omit to keep what was typed. */
  precision?: number;
  /** Show ',' thousands separators in the formatted text. Default false. */
  grouping?: boolean;
  /** Unit shown after the number, e.g. 'USD' or '%'. */
  unit?: ReactNode;
  /** 'sm' is a compact size; 'md' matches `--control-h`. Default 'md'. */
  size?: 'sm' | 'md';
  /** Stretch to the container's inline size. Default true. */
  fullWidth?: boolean;
  /** Hide the stepper buttons (arrow keys still step). */
  hideSteppers?: boolean;
  /** Select the whole number when the field receives focus. Default false. */
  selectOnFocus?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  placeholder?: string;
  id?: string;
  name?: string;
  /** Accessible name when there is no visible `label`. */
  'aria-label'?: string;
  'aria-describedby'?: string;
  /** Accessible names of the stepper buttons. Defaults 'Increase' / 'Decrease'. */
  incrementLabel?: string;
  decrementLabel?: string;
  onFocus?: (event: FocusEvent<HTMLInputElement>) => void;
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  /** Class for the outer field wrapper. */
  className?: string;
  ref?: Ref<HTMLInputElement>;
}

/**
 * Numeric input for prices, quantities and indicator settings.
 *
 * - A text input with a decimal keypad (`inputMode="decimal"`), exposed as a spinbutton. Typed
 *   ',' thousands separators are accepted; letters are rejected.
 * - ArrowUp/ArrowDown step by `step` (hold Shift, or use PageUp/PageDown, for x10). The stepper
 *   buttons repeat while held. The mouse wheel never changes the value.
 * - On blur and Enter the value is rounded to `precision`, clamped to `[min, max]` and reformatted;
 *   unparseable text reverts to the last valid value.
 */
export function NumberField({
  label,
  hideLabel,
  hint,
  error,
  value: valueProp,
  defaultValue = null,
  onChange,
  min,
  max,
  step = 1,
  precision,
  grouping = false,
  unit,
  size = 'md',
  fullWidth = true,
  hideSteppers = false,
  selectOnFocus = false,
  disabled = false,
  readOnly = false,
  required,
  placeholder,
  id: idProp,
  name,
  'aria-label': ariaLabel,
  'aria-describedby': describedBy,
  incrementLabel = 'Increase',
  decrementLabel = 'Decrease',
  onFocus,
  onBlur,
  onKeyDown,
  className,
  ref,
}: NumberFieldProps) {
  const id = useId(idProp);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mergedRef = useMemo(() => mergeRefs(inputRef, ref), [ref]);
  const [value, setValue] = useControllableState<number | null>({ value: valueProp, defaultValue, onChange });
  const constraints = { min, max, precision };
  const fieldProps = { label, hideLabel, hint, error };

  const [draft, setDraft] = useState(() => formatNumber(value, precision, grouping));
  const [seenValue, setSeenValue] = useState(value);
  const formatKey = `${precision ?? ''}|${grouping}`;
  const [seenFormat, setSeenFormat] = useState(formatKey);

  // Keep the text in step with an externally changed value or display format (derived state).
  if (!Object.is(seenValue, value) || seenFormat !== formatKey) {
    const formatChanged = seenFormat !== formatKey;
    setSeenValue(value);
    setSeenFormat(formatKey);
    if (formatChanged || !Object.is(parseNumber(draft), value)) setDraft(formatNumber(value, precision, grouping));
  }

  // Latest text and value, readable synchronously: held steppers can fire again before React re-renders.
  const latestRef = useRef({ draft, value });
  useInsertionEffect(() => {
    latestRef.current = { draft, value };
  });

  const apply = (next: number | null): void => {
    const text = formatNumber(next, precision, grouping);
    const previous = latestRef.current.value;
    latestRef.current = { draft: text, value: next };
    if (!Object.is(previous, next)) setValue(next);
    setDraft(text);
  };

  /** Rounds, clamps and reformats what is in the field; unparseable text falls back to the last valid value. */
  const commit = (): void => {
    const current = latestRef.current;
    const candidate = current.draft.trim() === '' ? null : (parseNumber(current.draft) ?? current.value);
    apply(normalizeNumber(candidate, constraints));
  };

  /** Steps the value; returns false when nothing changed (disabled, or already at a bound). */
  const stepBy = useEvent((direction: 1 | -1, multiplier: number = 1): boolean => {
    if (disabled || readOnly) return false;
    const current = latestRef.current;
    const base = current.draft.trim() === '' ? null : (parseNumber(current.draft) ?? current.value);
    const next = stepNumber(base, direction, step, constraints, multiplier);
    apply(next);
    return !Object.is(next, base);
  });

  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const text = event.target.value;
    if (!TYPEABLE.test(text)) return;
    setDraft(text);
    const parsed = text.trim() === '' ? null : parseNumber(text);
    // Unparseable intermediate text ("-", "1.2.") keeps the last valid value until blur.
    const previous = latestRef.current.value;
    const next = text.trim() === '' || parsed !== null ? parsed : previous;
    latestRef.current = { draft: text, value: next };
    if (!Object.is(previous, next)) setValue(next);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      stepBy(event.key === 'ArrowUp' ? 1 : -1, event.shiftKey ? 10 : 1);
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      stepBy(event.key === 'PageUp' ? 1 : -1, 10);
    } else if (event.key === 'Enter') {
      commit();
    }
  };

  // Press-and-hold repeat for the stepper buttons.
  const holdRef = useRef<{ delay: number | null; interval: number | null }>({ delay: null, interval: null });
  const stopHold = useEvent(() => {
    const hold = holdRef.current;
    if (hold.delay !== null) window.clearTimeout(hold.delay);
    if (hold.interval !== null) window.clearInterval(hold.interval);
    hold.delay = null;
    hold.interval = null;
  });
  useEffect(() => stopHold, [stopHold]);

  const startHold = (direction: 1 | -1) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || disabled || readOnly) return;
    stopHold();
    stepBy(direction);
    holdRef.current.delay = window.setTimeout(() => {
      holdRef.current.delay = null;
      holdRef.current.interval = window.setInterval(() => {
        // A button that reaches its bound becomes disabled and may never report pointerup.
        if (!stepBy(direction)) stopHold();
      }, HOLD_INTERVAL_MS);
    }, HOLD_DELAY_MS);
  };

  const stepperProps = (direction: 1 | -1) => ({
    type: 'button' as const,
    tabIndex: -1,
    className: 'k-number__step',
    onPointerDown: startHold(direction),
    onPointerUp: stopHold,
    onPointerLeave: stopHold,
    onPointerCancel: stopHold,
    // Keeps focus (and the caret) in the input while the buttons are used.
    onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault(),
    // Keyboard and assistive-technology activation arrives as a click without a pointer press.
    onClick: (event: { detail: number }) => {
      if (event.detail === 0) stepBy(direction);
    },
  });

  const atMin = value !== null && min !== undefined && value <= min;
  const atMax = value !== null && max !== undefined && value >= max;
  const valueText = value === null ? undefined : `${formatNumber(value, precision, grouping)}${typeof unit === 'string' ? ` ${unit}` : ''}`;

  return (
    <Field id={id} {...fieldProps} required={required} fullWidth={fullWidth} className={className}>
      <div className={cx('k-input', 'k-input--number', !hideSteppers && 'k-input--stepped', `k-input--${size}`, error ? 'k-input--invalid' : null, disabled && 'k-input--disabled')}>
        <input
          ref={mergedRef}
          id={id}
          name={name}
          type="text"
          inputMode="decimal"
          role="spinbutton"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          className="k-input__control"
          value={draft}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={readOnly}
          required={required}
          aria-label={ariaLabel}
          aria-valuenow={value ?? undefined}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuetext={valueText}
          aria-invalid={error ? true : undefined}
          aria-describedby={fieldDescribedBy(id, fieldProps, describedBy)}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={(event) => {
            onFocus?.(event);
            if (selectOnFocus) event.currentTarget.select();
          }}
          onBlur={(event) => {
            commit();
            onBlur?.(event);
          }}
        />
        {unit ? <span className="k-input__unit">{unit}</span> : null}
        {hideSteppers ? null : (
          <span className="k-number__steppers">
            <button {...stepperProps(1)} aria-label={incrementLabel} disabled={disabled || readOnly || atMax}>
              <Icon name="chevron-up" size={12} />
            </button>
            <button {...stepperProps(-1)} aria-label={decrementLabel} disabled={disabled || readOnly || atMin}>
              <Icon name="chevron-down" size={12} />
            </button>
          </span>
        )}
      </div>
    </Field>
  );
}
