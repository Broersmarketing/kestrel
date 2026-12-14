import type { HTMLAttributes, Ref } from 'react';
import { cx } from './cx';
import './primitives.css';

/** Props for {@link VisuallyHidden}. */
export interface VisuallyHiddenProps extends HTMLAttributes<HTMLSpanElement> {
  ref?: Ref<HTMLSpanElement>;
}

/**
 * Hides content visually while keeping it available to screen readers.
 * Use it for labels that sighted users get from an icon or from layout.
 */
export function VisuallyHidden({ className, ref, ...rest }: VisuallyHiddenProps) {
  return <span ref={ref} className={cx('k-visually-hidden', className)} {...rest} />;
}
