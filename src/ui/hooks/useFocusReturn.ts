import { useLayoutEffect } from 'react';
import { focusElement } from '../dom';

/**
 * While `active` is true, remembers the element that had focus when it became active and gives
 * focus back to it when `active` turns false or the component unmounts. Does nothing if that
 * element has left the document in the meantime.
 *
 * The previous element is recorded in a layout effect, so move focus into the new scope from an
 * effect that runs afterwards (`useEffect`, or a layout effect declared after this hook), not from
 * a child's ref callback or `autoFocus`.
 */
export function useFocusReturn(active: boolean): void {
  useLayoutEffect(() => {
    if (!active) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      if (previous && previous !== document.body) focusElement(previous);
    };
  }, [active]);
}
