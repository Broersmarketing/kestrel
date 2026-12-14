import type { CSSProperties, HTMLAttributes, Ref } from 'react';
import { cx } from './cx';
import './primitives.css';

/** Props for {@link Skeleton}. */
export interface SkeletonProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
  /** 'block' fills a rectangle, 'text' is one line of text height, 'circle' is round. Default 'block'. */
  variant?: 'block' | 'text' | 'circle';
  /** CSS inline size; numbers are pixels. Defaults: 100% (block/text), 32px (circle). */
  width?: number | string;
  /** CSS block size; numbers are pixels. Defaults: 16px (block), 1em (text), equals width (circle). */
  height?: number | string;
  ref?: Ref<HTMLSpanElement>;
}

function toLength(value: number | string | undefined): string | undefined {
  if (value === undefined) return undefined;
  return typeof value === 'number' ? `${value}px` : value;
}

/**
 * Placeholder shape shown while content loads. It is hidden from assistive technology; put
 * `aria-busy="true"` on the region that is loading. The shimmer is switched off under reduced
 * motion.
 */
export function Skeleton({ variant = 'block', width, height, className, style, ref, ...rest }: SkeletonProps) {
  const sized: CSSProperties = { ...style };
  const inline = toLength(width);
  const block = toLength(height) ?? (variant === 'circle' ? inline : undefined);
  if (inline) sized.inlineSize = inline;
  if (block) sized.blockSize = block;
  return <span ref={ref} aria-hidden="true" className={cx('k-skeleton', `k-skeleton--${variant}`, className)} style={sized} {...rest} />;
}
