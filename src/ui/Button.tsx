import type { ButtonHTMLAttributes, MouseEvent, Ref } from 'react';
import { cx } from './cx';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { Spinner } from './Spinner';
import './Button.css';

/** Visual role of a button. 'buy' and 'sell' use the market direction colours. */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'buy' | 'sell';

/** Control height: sm is compact, md is `--control-h`, lg is `--control-h-lg`. */
export type ButtonSize = 'sm' | 'md' | 'lg';

/** Props for {@link Button}. */
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Default 'secondary'. Use one 'primary' per view at most. */
  variant?: ButtonVariant;
  /** Default 'md'. */
  size?: ButtonSize;
  /**
   * Shows a spinner over the label, sets `aria-busy` and ignores clicks. The button keeps its width
   * and stays focusable so keyboard focus is not lost while work is in flight.
   */
  loading?: boolean;
  /** Icon before the label. */
  leadingIcon?: IconName;
  /** Icon after the label. */
  trailingIcon?: IconName;
  /** Stretch to the container's inline size. */
  fullWidth?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

const ICON_SIZE: Record<ButtonSize, number> = { sm: 14, md: 16, lg: 18 };

/**
 * The standard push button. Defaults to `type="button"` so it never submits a form by accident.
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  leadingIcon,
  trailingIcon,
  fullWidth = false,
  className,
  children,
  type = 'button',
  onClick,
  ref,
  ...rest
}: ButtonProps) {
  const handleClick = (event: MouseEvent<HTMLButtonElement>): void => {
    if (loading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  return (
    <button
      ref={ref}
      type={type}
      className={cx('k-btn', `k-btn--${variant}`, `k-btn--${size}`, fullWidth && 'k-btn--full', loading && 'k-btn--loading', className)}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onClick={handleClick}
      {...rest}
    >
      <span className="k-btn__content">
        {leadingIcon ? <Icon name={leadingIcon} size={ICON_SIZE[size]} className="k-btn__icon" /> : null}
        {children !== undefined && children !== null ? <span className="k-btn__label">{children}</span> : null}
        {trailingIcon ? <Icon name={trailingIcon} size={ICON_SIZE[size]} className="k-btn__icon" /> : null}
      </span>
      {loading ? <Spinner size={size === 'lg' ? 'md' : 'sm'} label="" className="k-btn__spinner" /> : null}
    </button>
  );
}
