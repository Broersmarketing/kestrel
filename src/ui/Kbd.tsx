import type { HTMLAttributes, ReactNode, Ref } from 'react';
import { cx } from './cx';
import { formatHotkey } from './hooks/hotkeys';
import './primitives.css';

/** Props for {@link Kbd}. */
export interface KbdProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  /**
   * A hotkey combo in `useHotkeys` syntax (`'mod+k'`, `'shift+/'`). It is split into one key cap
   * per key and labelled for the current platform (⌘ on Apple platforms, Ctrl elsewhere).
   */
  combo?: string;
  /** Literal key-cap content, used when `combo` is not given. */
  children?: ReactNode;
  ref?: Ref<HTMLElement>;
}

/**
 * Keyboard key cap(s). `<Kbd combo="mod+k" />` renders "⌘ K" or "Ctrl K"; `<Kbd>Esc</Kbd>` renders
 * a single cap.
 */
export function Kbd({ combo, children, className, ref, ...rest }: KbdProps) {
  if (combo) {
    const keys = formatHotkey(combo);
    return (
      <span ref={ref} className={cx('k-kbd-group', className)} {...rest}>
        {keys.map((key, index) => (
          <kbd key={`${key}-${index}`} className="k-kbd">
            {key}
          </kbd>
        ))}
      </span>
    );
  }
  return (
    <kbd ref={ref} className={cx('k-kbd', className)} {...rest}>
      {children}
    </kbd>
  );
}
