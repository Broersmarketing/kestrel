import { useEffect, useMemo, useRef } from 'react';
import type { ChangeEvent, InputHTMLAttributes, ReactNode, Ref } from 'react';
import { cx } from './cx';
import { mergeRefs } from './dom';
import { Icon } from './Icon';
import './Toggle.css';

/** Props for {@link Checkbox}. */
export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> {
  /** Called with the new state when the user toggles the box. */
  onCheckedChange?: (checked: boolean) => void;
  /** Show the mixed state (some of a group selected). Announced as "mixed". */
  indeterminate?: boolean;
  /** Visible label; clicking it toggles the box. Without it, pass `aria-label`. */
  label?: ReactNode;
  /** Class for the wrapping label element. */
  className?: string;
  ref?: Ref<HTMLInputElement>;
}

/**
 * A native checkbox with a themed box. Works controlled (`checked`) or uncontrolled
 * (`defaultChecked`); the checked state is drawn as a check mark and the mixed state as a dash.
 */
export function Checkbox({ onCheckedChange, onChange, indeterminate = false, label, className, disabled, ref, ...rest }: CheckboxProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mergedRef = useMemo(() => mergeRefs(inputRef, ref), [ref]);
  useEffect(() => {
    if (inputRef.current) inputRef.current.indeterminate = indeterminate;
  }, [indeterminate]);
  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    onChange?.(event);
    onCheckedChange?.(event.target.checked);
  };
  return (
    <label className={cx('k-checkbox', disabled && 'k-checkbox--disabled', className)}>
      <input ref={mergedRef} type="checkbox" className="k-checkbox__input" disabled={disabled} onChange={handleChange} {...rest} />
      <span className="k-checkbox__box" aria-hidden="true">
        <Icon name="check" size={12} className="k-checkbox__check" />
        <Icon name="minus" size={12} className="k-checkbox__dash" />
      </span>
      {label ? <span className="k-checkbox__label">{label}</span> : null}
    </label>
  );
}
