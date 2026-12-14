import type { HTMLAttributes, Ref } from 'react';
import { cx } from './cx';
import './primitives.css';

/** Props for {@link ScrollArea}. */
export interface ScrollAreaProps extends HTMLAttributes<HTMLDivElement> {
  /** Which axes may scroll. Default 'y'. */
  axis?: 'x' | 'y' | 'both';
  ref?: Ref<HTMLDivElement>;
}

/**
 * A native scroll container with thin, themed scrollbars and contained overscroll.
 * Give it a bounded size (flex child with `min-block-size: 0`, or an explicit height). If its
 * content has no focusable elements, pass `tabIndex={0}` and an `aria-label` so keyboard users can
 * scroll it.
 */
export function ScrollArea({ axis = 'y', className, ref, ...rest }: ScrollAreaProps) {
  return <div ref={ref} className={cx('k-scroll', `k-scroll--${axis}`, className)} {...rest} />;
}
