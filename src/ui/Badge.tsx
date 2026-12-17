import type { HTMLAttributes, Ref } from 'react';
import { cx } from './cx';
import { Icon } from './Icon';
import type { IconName } from './icons';
import './Badge.css';

/** Colour role of a {@link Badge}. 'up' and 'down' are reserved for market direction and buy/sell. */
export type BadgeTone = 'neutral' | 'accent' | 'up' | 'down' | 'warn' | 'info';

/** Props for {@link Badge}. */
export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  /** Default 'neutral'. */
  tone?: BadgeTone;
  /** Leading icon. Takes precedence over `dot`. */
  icon?: IconName;
  /** Show a small leading status dot in the tone colour. */
  dot?: boolean;
  ref?: Ref<HTMLSpanElement>;
}

/**
 * Compact status label, e.g. "Delayed", "Filled", "Market closed". The tone tints the badge, but
 * the text itself must carry the meaning: colour is never the only signal.
 */
export function Badge({ tone = 'neutral', icon, dot = false, className, children, ref, ...rest }: BadgeProps) {
  return (
    <span ref={ref} className={cx('k-badge', `k-badge--${tone}`, className)} {...rest}>
      {icon ? <Icon name={icon} size={12} className="k-badge__icon" /> : dot ? <span className="k-badge__dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
