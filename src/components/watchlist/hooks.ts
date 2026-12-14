import { useCallback, useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

/** State and trigger of a polite live region. */
export interface Announcer {
  /** Text to render inside the live region. */
  message: string;
  /** Speaks `text`. Repeating the same text is announced again. */
  announce: (text: string) => void;
}

/**
 * Drives a visually hidden `role="status"` region. A live region only speaks when its text
 * changes, so a repeated message alternates a trailing no-break space.
 */
export function useAnnouncer(): Announcer {
  const [state, setState] = useState({ text: '', flip: false });
  const announce = useCallback((text: string): void => {
    setState((previous) => ({ text, flip: previous.text === text ? !previous.flip : false }));
  }, []);
  return { message: state.flip ? `${state.text} ` : state.text, announce };
}

/**
 * True while the element is narrower than `threshold` CSS pixels. Used to swap labelled buttons
 * for icon buttons in a narrow panel. Reports false where ResizeObserver is unavailable.
 */
export function useIsNarrow(ref: RefObject<HTMLElement | null>, threshold: number): boolean {
  const [narrow, setNarrow] = useState(false);
  // Measured before the first paint, so the header does not flash the wide layout.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver !== 'function') return;
    const update = (width: number): void => {
      if (width > 0) setNarrow(width < threshold);
    };
    update(element.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) update(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, threshold]);
  return narrow;
}
