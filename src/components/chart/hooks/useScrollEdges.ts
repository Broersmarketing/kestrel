import { useEffect, useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

/** Which sides of a scroller have content scrolled out of view. */
export interface ScrollEdges {
  start: boolean;
  end: boolean;
}

const NONE: ScrollEdges = Object.freeze({ start: false, end: false });

/**
 * Reports whether a scrollable element has more content before or after the visible part along
 * `axis`, so CSS can fade that edge as a scroll affordance. Re-measured on scroll, on resize and
 * after every render (its content may have changed).
 */
export function useScrollEdges(ref: RefObject<HTMLElement | null>, axis: 'x' | 'y' = 'x'): ScrollEdges {
  const [edges, setEdges] = useState<ScrollEdges>(NONE);

  const measure = (): void => {
    const element = ref.current;
    if (!element) return;
    const max = axis === 'x' ? element.scrollWidth - element.clientWidth : element.scrollHeight - element.clientHeight;
    const offset = Math.abs(axis === 'x' ? element.scrollLeft : element.scrollTop);
    const start = max > 1 && offset > 1;
    const end = max > 1 && offset < max - 1;
    setEdges((previous) => (previous.start === start && previous.end === end ? previous : { start, end }));
  };

  useLayoutEffect(measure);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    measure();
    element.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    return () => {
      element.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
    // `measure` only reads the ref, the axis and the state setter.
  }, [ref, axis]);

  return edges;
}
