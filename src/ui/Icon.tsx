import type { Ref, SVGAttributes } from 'react';
import { cx } from './cx';
import { ICON_SHAPES } from './icons';
import type { IconName } from './icons';
import './Icon.css';

/** Props for {@link Icon}. */
export interface IconProps extends Omit<SVGAttributes<SVGSVGElement>, 'name' | 'children'> {
  /** Which glyph to draw. */
  name: IconName;
  /** Rendered width and height in CSS pixels (or any CSS length). Default 16. */
  size?: number | string;
  /**
   * Accessible name. Omit it for decorative icons (the default): the icon is then hidden from
   * assistive technology and the surrounding control must carry the label.
   */
  label?: string;
  ref?: Ref<SVGSVGElement>;
}

/**
 * Renders one of the original Kestrel line icons as inline SVG. It inherits `currentColor`, does
 * not shrink inside flex rows, and is `aria-hidden` unless a `label` is given.
 */
export function Icon({ name, size = 16, label, className, ref, ...rest }: IconProps) {
  return (
    <svg
      ref={ref}
      className={cx('k-icon', className)}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      data-icon={name}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      {...rest}
    >
      {ICON_SHAPES[name]}
    </svg>
  );
}
