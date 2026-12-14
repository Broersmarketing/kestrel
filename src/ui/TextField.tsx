import { useMemo, useRef } from 'react';
import type { ChangeEvent, InputHTMLAttributes, Ref } from 'react';
import { cx } from './cx';
import { mergeRefs } from './dom';
import { Field, fieldDescribedBy } from './Field';
import type { FieldLabelProps } from './Field';
import { useControllableState } from './hooks/useControllableState';
import { useId } from './hooks/useId';
import { Icon } from './Icon';
import type { IconName } from './icons';

/** Props for {@link TextField}. */
export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'value' | 'defaultValue'>, FieldLabelProps {
  /** Controlled value. */
  value?: string;
  /** Initial value when uncontrolled. Default ''. */
  defaultValue?: string;
  /** Called with the new text on every edit and when cleared. */
  onValueChange?: (value: string) => void;
  /** Icon inside the field, before the text. */
  leadingIcon?: IconName;
  /** Show a clear button while the field has text. Clearing refocuses the input. */
  clearable?: boolean;
  /** Accessible name of the clear button. Default 'Clear'. */
  clearLabel?: string;
  /** 'sm' is a compact toolbar size; 'md' matches `--control-h`. Default 'md'. */
  size?: 'sm' | 'md';
  /** Stretch to the container's inline size. Default true. */
  fullWidth?: boolean;
  /** Class for the outer field wrapper. */
  className?: string;
  ref?: Ref<HTMLInputElement>;
}

/**
 * Single-line text input with optional label, hint, error, leading icon and clear button.
 * Errors set `aria-invalid` and are linked with `aria-describedby`.
 */
export function TextField({
  label,
  hideLabel,
  hint,
  error,
  value: valueProp,
  defaultValue = '',
  onValueChange,
  onChange,
  leadingIcon,
  clearable = false,
  clearLabel = 'Clear',
  size = 'md',
  fullWidth = true,
  className,
  id: idProp,
  type = 'text',
  disabled,
  required,
  ref,
  'aria-describedby': describedBy,
  ...rest
}: TextFieldProps) {
  const id = useId(idProp);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [value, setValue] = useControllableState({ value: valueProp, defaultValue, onChange: onValueChange });
  const fieldProps = { label, hideLabel, hint, error };
  const mergedRef = useMemo(() => mergeRefs(inputRef, ref), [ref]);

  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    onChange?.(event);
    setValue(event.target.value);
  };

  const showClear = clearable && value !== '' && !disabled && !rest.readOnly;

  return (
    <Field id={id} {...fieldProps} required={required} fullWidth={fullWidth} className={className}>
      <div className={cx('k-input', `k-input--${size}`, error ? 'k-input--invalid' : null, disabled && 'k-input--disabled')}>
        {leadingIcon ? <Icon name={leadingIcon} size={16} className="k-input__icon" /> : null}
        <input
          ref={mergedRef}
          id={id}
          type={type}
          className="k-input__control"
          value={value}
          onChange={handleChange}
          disabled={disabled}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={fieldDescribedBy(id, fieldProps, describedBy)}
          {...rest}
        />
        {showClear ? (
          <button
            type="button"
            className="k-input__clear"
            aria-label={clearLabel}
            onClick={() => {
              setValue('');
              inputRef.current?.focus();
            }}
          >
            <Icon name="close" size={14} />
          </button>
        ) : null}
      </div>
    </Field>
  );
}
