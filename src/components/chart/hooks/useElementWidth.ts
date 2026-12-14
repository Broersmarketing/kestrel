import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

/**
 * The inline size of `ref`'s element in CSS px, or null before the first measurement and where
 * sizes cannot be observed. A hidden element (width 0) keeps its last visible width, so a layout
 * chosen from it does not flip while the element is `display: none`.
 */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver !== 'function') return;
    const measure = (): void => {
      const next = Math.round(element.clientWidth);
      if (next > 0) setWidth(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  return width;
}

/**
 * False while `ref`'s element is not rendered (`display: none`, the `hidden` attribute) or is
 * scrolled completely out of view; true otherwise and wherever that cannot be observed.
 */
export function useIsShown(ref: RefObject<HTMLElement | null>): boolean {
  const [shown, setShown] = useState(true);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver((entries) => {
      const latest = entries[entries.length - 1];
      if (latest) setShown(latest.isIntersecting);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  return shown;
}
