import type { ReactNode } from 'react';
import { cx } from './cx';
import { Icon } from './Icon';
import './primitives.css';
import './Field.css';

/** Label, hint and error props shared by TextField, NumberField and Select. */
export interface FieldLabelProps {
  /** Visible label. When omitted, pass `aria-label` to the control instead. */
  label?: ReactNode;
  /** Keep the label for assistive technology but hide it visually. */
  hideLabel?: boolean;
  /** Helper text under the control. */
  hint?: ReactNode;
  /**
   * Error message. When set the control is marked `aria-invalid`, the message replaces the hint
   * and is announced (`role="alert"`), and it is shown with an icon as well as colour.
   */
  error?: ReactNode;
}

interface FieldProps extends FieldLabelProps {
  /** Id of the control the label points at. */
  id: string;
  required?: boolean;
  fullWidth?: boolean;
  className?: string;
  children: ReactNode;
}

/** Ids of a field's hint and error elements, derived from the control id. */
export function fieldIds(id: string): { hint: string; error: string } {
  return { hint: `${id}-hint`, error: `${id}-error` };
}

/** Builds the control's `aria-describedby` from whichever of hint/error is rendered. */
export function fieldDescribedBy(id: string, props: FieldLabelProps, extra?: string): string | undefined {
  const ids = fieldIds(id);
  const parts = [extra, props.error ? ids.error : props.hint ? ids.hint : undefined].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : undefined;
}

/** Layout wrapper that renders a control's label, hint and error. Internal to the form fields. */
export function Field({ id, label, hideLabel, hint, error, required, fullWidth, className, children }: FieldProps) {
  const ids = fieldIds(id);
  return (
    <div className={cx('k-field', fullWidth && 'k-field--full', className)}>
      {label ? (
        <label htmlFor={id} className={cx('k-field__label', hideLabel && 'k-visually-hidden')}>
          {label}
          {required ? (
            <span className="k-field__required" aria-hidden="true">
              {' '}
              *
            </span>
          ) : null}
        </label>
      ) : null}
      {children}
      {error ? (
        <div id={ids.error} className="k-field__error" role="alert">
          <Icon name="warning" size={14} className="k-field__error-icon" />
          <span>{error}</span>
        </div>
      ) : hint ? (
        <div id={ids.hint} className="k-field__hint">
          {hint}
        </div>
      ) : null}
    </div>
  );
}
