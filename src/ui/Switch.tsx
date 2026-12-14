import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cx } from './cx';
import { useControllableState } from './hooks/useControllableState';
import './Toggle.css';

/** Props for {@link Switch}. */
export interface SwitchProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'children' | 'role'> {
  /** Controlled state. */
  checked?: boolean;
  /** Initial state when uncontrolled. Default false. */
  defaultChecked?: boolean;
  /** Called with the new state when the user toggles the switch. */
  onCheckedChange?: (checked: boolean) => void;
  /** Visible label; clicking it toggles the switch. Without it, pass `aria-label`. */
  label?: ReactNode;
  /** Put the label before the switch and push the switch to the end of the row (settings lists). */
  labelFirst?: boolean;
  /** Class for the wrapping label element. */
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * An on/off switch for settings that apply immediately (`role="switch"`). Space and Enter toggle
 * it. State is shown by the thumb position and fill, not by colour alone.
 */
export function Switch({ checked: checkedProp, defaultChecked = false, onCheckedChange, label, labelFirst = false, className, disabled, onClick, ref, ...rest }: SwitchProps) {
  const [checked, setChecked] = useControllableState({ value: checkedProp, defaultValue: defaultChecked, onChange: onCheckedChange });
  return (
    <label className={cx('k-switch', labelFirst && 'k-switch--label-first', disabled && 'k-switch--disabled', className)}>
      <button
        ref={ref}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        className="k-switch__track"
        onClick={(event) => {
          onClick?.(event);
          if (!event.defaultPrevented) setChecked(!checked);
        }}
        {...rest}
      >
        <span className="k-switch__thumb" aria-hidden="true" />
      </button>
      {label ? <span className="k-switch__label">{label}</span> : null}
    </label>
  );
}
