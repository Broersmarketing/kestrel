import type { HTMLAttributes, Ref } from 'react';
import { cx } from './cx';
import './primitives.css';

/** Props for {@link Spinner}. */
export interface SpinnerProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  /** Diameter: sm 12px, md 16px, lg 24px. Default 'md'. */
  size?: 'sm' | 'md' | 'lg';
  /**
   * Text announced to screen readers. Default 'Loading'. Pass an empty string for a purely
   * decorative spinner inside a control that already reports `aria-busy`.
   */
  label?: string;
  ref?: Ref<HTMLSpanElement>;
}

/**
 * Indeterminate progress indicator. Exposed as `role="status"` with its label, so it is announced
 * politely when it appears. Under reduced motion it stays visible as a static arc.
 */
export function Spinner({ size = 'md', label = 'Loading', className, ref, ...rest }: SpinnerProps) {
  const a11y = label ? ({ role: 'status', 'aria-label': label } as const) : ({ 'aria-hidden': true } as const);
  return (
    <span ref={ref} className={cx('k-spinner', `k-spinner--${size}`, className)} {...a11y} {...rest}>
      <svg className="k-spinner__svg" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
        <circle className="k-spinner__track" cx="12" cy="12" r="9" strokeWidth="2.4" />
        <path className="k-spinner__arc" d="M12 3a9 9 0 019 9" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    </span>
  );
}
