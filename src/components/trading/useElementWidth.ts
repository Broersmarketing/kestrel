import { useLayoutEffect, useState } from 'react';
import type { RefCallback } from 'react';

/**
 * Tracks the inline size of an element so a panel can lay itself out from the space it is given
 * rather than from the viewport. Returns a ref callback and the width in CSS px:
 *  - `undefined` until the element has been measured (the first measurement happens before
 *    paint, so nothing is ever painted in this state);
 *  - `null` when it was measured but has no width (hidden, or an environment without layout):
 *    callers pick a default for that;
 *  - otherwise the rounded width, kept up to date with a ResizeObserver.
 */
export function useElementWidth<T extends HTMLElement>(): [RefCallback<T>, number | null | undefined] {
  const [node, setNode] = useState<T | null>(null);
  const [width, setWidth] = useState<number | null | undefined>(undefined);

  useLayoutEffect(() => {
    if (!node) return undefined;
    const apply = (value: number): void => {
      setWidth(Number.isFinite(value) && value > 0 ? Math.round(value) : null);
    };
    apply(node.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) apply(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);

  return [setNode, width];
}
