import type { ButtonHTMLAttributes, MouseEvent, Ref } from 'react';
import { cx } from './cx';
import { ariaKeyShortcut } from './hooks/hotkeys';
import { Icon } from './Icon';
import type { IconName } from './icons';
import type { Placement } from './position';
import { Spinner } from './Spinner';
import { Tooltip } from './Tooltip';
import type { ButtonSize } from './Button';
import './Button.css';

/** Props for {@link IconButton}. */
export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  /** The glyph to show. */
  icon: IconName;
  /** Required accessible name; also shown as the tooltip. */
  label: string;
  /** Default 'md' (a square of `--control-h`). */
  size?: ButtonSize;
  /** Default 'ghost'. */
  variant?: 'ghost' | 'secondary' | 'primary' | 'danger';
  /**
   * Toggle state. When defined the button is exposed as a toggle (`aria-pressed`) and gets the
   * accent "on" treatment while true.
   */
  pressed?: boolean;
  /** Hotkey combo (`'mod+z'`) shown in the tooltip and exposed via `aria-keyshortcuts`. Display only. */
  shortcut?: string;
  /** Tooltip side. Default 'top'. */
  tooltipPlacement?: Placement;
  /** Suppress the tooltip (the accessible name stays). */
  hideTooltip?: boolean;
  /** Replace the icon with a spinner, set `aria-busy` and ignore clicks. */
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

const ICON_SIZE: Record<ButtonSize, number> = { sm: 14, md: 16, lg: 20 };

/**
 * A square button that shows only an icon. The `label` is mandatory: it is the accessible name
 * and the tooltip. The tooltip hides itself while the button's own popover is open
 * (`aria-expanded="true"`).
 */
export function IconButton({
  icon,
  label,
  size = 'md',
  variant = 'ghost',
  pressed,
  shortcut,
  tooltipPlacement = 'top',
  hideTooltip = false,
  loading = false,
  className,
  type = 'button',
  onClick,
  ref,
  ...rest
}: IconButtonProps) {
  const handleClick = (event: MouseEvent<HTMLButtonElement>): void => {
    if (loading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  return (
    <Tooltip content={label} shortcut={shortcut} placement={tooltipPlacement} disabled={hideTooltip} describeChild={false}>
      <button
        ref={ref}
        type={type}
        className={cx('k-btn', 'k-btn--icon', `k-btn--${variant}`, `k-btn--${size}`, loading && 'k-btn--loading', className)}
        aria-label={label}
        aria-pressed={pressed}
        aria-keyshortcuts={shortcut ? ariaKeyShortcut(shortcut) : undefined}
        aria-busy={loading || undefined}
        aria-disabled={loading || undefined}
        onClick={handleClick}
        {...rest}
      >
        <span className="k-btn__content">
          <Icon name={icon} size={ICON_SIZE[size]} className="k-btn__icon" />
        </span>
        {loading ? <Spinner size="sm" label="" className="k-btn__spinner" /> : null}
      </button>
    </Tooltip>
  );
}
