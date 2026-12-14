import type { ChangeEvent, Ref, SelectHTMLAttributes } from 'react';
import { cx } from './cx';
import { Field, fieldDescribedBy } from './Field';
import type { FieldLabelProps } from './Field';
import { useId } from './hooks/useId';
import { Icon } from './Icon';

/** One option of a {@link Select}. */
export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

/** Props for {@link Select}. */
export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size' | 'multiple'>, FieldLabelProps {
  /** Options to render. Alternatively pass `<option>` / `<optgroup>` children. */
  options?: readonly SelectOption[];
  /** Called with the selected option's value. */
  onValueChange?: (value: string) => void;
  /** Text of a leading disabled option shown while nothing is selected (value ''). */
  placeholder?: string;
  /** 'sm' is a compact size; 'md' matches `--control-h`. Default 'md'. */
  size?: 'sm' | 'md';
  /** Stretch to the container's inline size. Default true. */
  fullWidth?: boolean;
  /** Class for the outer field wrapper. */
  className?: string;
  ref?: Ref<HTMLSelectElement>;
}

/**
 * A styled native `<select>`. Native on purpose: it gets the platform picker on phones and full
 * keyboard and screen-reader support for free.
 */
export function Select({
  label,
  hideLabel,
  hint,
  error,
  options,
  onValueChange,
  onChange,
  placeholder,
  size = 'md',
  fullWidth = true,
  className,
  id: idProp,
  disabled,
  required,
  children,
  ref,
  'aria-describedby': describedBy,
  ...rest
}: SelectProps) {
  const id = useId(idProp);
  const fieldProps = { label, hideLabel, hint, error };
  const handleChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    onChange?.(event);
    onValueChange?.(event.target.value);
  };
  return (
    <Field id={id} {...fieldProps} required={required} fullWidth={fullWidth} className={className}>
      <div className={cx('k-input', 'k-select', `k-input--${size}`, error ? 'k-input--invalid' : null, disabled && 'k-input--disabled')}>
        <select
          ref={ref}
          id={id}
          className="k-select__control"
          disabled={disabled}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={fieldDescribedBy(id, fieldProps, describedBy)}
          onChange={handleChange}
          {...rest}
        >
          {placeholder !== undefined ? (
            <option value="" disabled>
              {placeholder}
            </option>
          ) : null}
          {options?.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
          {children}
        </select>
        <Icon name="chevron-down" size={14} className="k-select__chevron" />
      </div>
    </Field>
  );
}
