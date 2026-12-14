import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

/** Extra room, in CSS px, the parent must offer before the full presentation comes back. */
const HYSTERESIS = 12;

/** Inline space `parent` can give to `element`: its content box minus its other in-flow children. */
function availableWidth(parent: HTMLElement, element: HTMLElement): number {
  const style = getComputedStyle(parent);
  const gap = Number.parseFloat(style.columnGap) || 0;
  let space = parent.clientWidth - (Number.parseFloat(style.paddingLeft) || 0) - (Number.parseFloat(style.paddingRight) || 0);
  for (const sibling of Array.from(parent.children)) {
    if (sibling === element || !(sibling instanceof HTMLElement)) continue;
    const position = getComputedStyle(sibling).position;
    if (position === 'absolute' || position === 'fixed') continue;
    space -= sibling.offsetWidth + gap;
  }
  return space;
}

/**
 * Tells a row that sizes itself to its content when to switch to a tighter presentation: true
 * while the full one does not fit the space its parent offers.
 *
 * The row's own width cannot answer that (it follows the content), so the parent is measured. The
 * width the full presentation needed is remembered and the row switches back only once the parent
 * offers that much again plus a margin, so the two presentations never flip back and forth.
 * Always false where sizes cannot be observed.
 */
export function useOverflowCollapse(ref: RefObject<HTMLElement | null>): boolean {
  const [collapsed, setCollapsed] = useState(false);
  const collapsedRef = useRef(false);
  const neededRef = useRef(0);

  useLayoutEffect(() => {
    const element = ref.current;
    const parent = element?.parentElement;
    if (!element || !parent || typeof ResizeObserver !== 'function') return;

    const measure = (): void => {
      const space = availableWidth(parent, element);
      if (space <= 0) return; // not laid out (hidden): keep the current presentation
      if (!collapsedRef.current) {
        const needed = element.scrollWidth + (element.offsetWidth - element.clientWidth);
        if (needed > space + 1) {
          neededRef.current = needed;
          collapsedRef.current = true;
          setCollapsed(true);
        }
      } else if (space >= neededRef.current + HYSTERESIS) {
        collapsedRef.current = false;
        setCollapsed(false);
      }
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  return collapsed;
}
