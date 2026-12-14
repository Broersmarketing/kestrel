import type { HTMLAttributes, Ref } from 'react';
import { cx } from './cx';
import './primitives.css';

/** Props for {@link Divider}. */
export interface DividerProps extends HTMLAttributes<HTMLDivElement> {
  /** Direction of the line. Default 'horizontal'. A vertical divider stretches to its flex row. */
  orientation?: 'horizontal' | 'vertical';
  /** When true (default) the divider is purely visual and hidden from assistive technology. */
  decorative?: boolean;
  ref?: Ref<HTMLDivElement>;
}

/** A hairline separator between groups of content or toolbar controls. */
export function Divider({ orientation = 'horizontal', decorative = true, className, ref, ...rest }: DividerProps) {
  return (
    <div
      ref={ref}
      className={cx('k-divider', `k-divider--${orientation}`, className)}
      {...(decorative ? { 'aria-hidden': true } : { role: 'separator', 'aria-orientation': orientation })}
      {...rest}
    />
  );
}
