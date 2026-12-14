import { useEffect } from 'react';
import type { RefObject } from 'react';
import { useEvent } from './useEvent';

/**
 * Calls `handler` when a pointer goes down outside every element in `refs`.
 * Listens in the capture phase so it still fires when inner code stops propagation.
 * Pass `enabled = false` to detach the listener.
 */
export function useOnClickOutside(
  refs: RefObject<Element | null> | readonly RefObject<Element | null>[],
  handler: (event: PointerEvent) => void,
  enabled = true,
): void {
  const onOutside = useEvent(handler);
  const getRefs = useEvent(() => (Array.isArray(refs) ? (refs as readonly RefObject<Element | null>[]) : [refs as RefObject<Element | null>]));

  useEffect(() => {
    if (!enabled) return;
    const listener = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      for (const ref of getRefs()) {
        if (ref.current && ref.current.contains(target)) return;
      }
      onOutside(event);
    };
    document.addEventListener('pointerdown', listener, true);
    return () => document.removeEventListener('pointerdown', listener, true);
  }, [enabled, onOutside, getRefs]);
}
