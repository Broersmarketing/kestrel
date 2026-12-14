import { useCallback, useState } from 'react';
import type { FocusEvent, KeyboardEvent } from 'react';
import { focusAndReveal } from '../../../ui';

const ITEM_ATTRIBUTE = 'data-roving-item';

/** Props to spread on the toolbar element. */
export interface RovingToolbarProps {
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  onFocus: (event: FocusEvent<HTMLElement>) => void;
}

/** What {@link useRovingToolbar} returns. */
export interface RovingToolbar {
  toolbarProps: RovingToolbarProps;
  /** Props for one item: marks it as a roving item and puts only the active one in the Tab order. */
  itemProps: (id: string) => { [ITEM_ATTRIBUTE]: string; tabIndex: 0 | -1 };
}

/**
 * Roving tabindex for a toolbar (WAI-ARIA toolbar pattern): the toolbar is one Tab stop, the
 * arrow keys move between its items (wrapping), Home and End jump to the ends. The item that had
 * focus last stays the Tab stop. Both arrow axes work, so the same toolbar can be laid out
 * vertically or horizontally.
 */
export function useRovingToolbar(firstId: string): RovingToolbar {
  const [activeId, setActiveId] = useState(firstId);

  const onKeyDown = useCallback((event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight';
    const backward = event.key === 'ArrowUp' || event.key === 'ArrowLeft';
    if (!forward && !backward && event.key !== 'Home' && event.key !== 'End') return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(`[${ITEM_ATTRIBUTE}]`));
    if (items.length === 0) return;
    const current = items.findIndex((item) => item === document.activeElement);
    if (current === -1) return; // focus is in something else (a popover rendered inside the toolbar)
    event.preventDefault();
    let next: number;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else next = (current + (forward ? 1 : -1) + items.length) % items.length;
    focusAndReveal(items[next]);
  }, []);

  const onFocus = useCallback((event: FocusEvent<HTMLElement>) => {
    const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(`[${ITEM_ATTRIBUTE}]`) : null;
    const id = target?.getAttribute(ITEM_ATTRIBUTE);
    if (id) setActiveId(id);
  }, []);

  const itemProps = useCallback((id: string) => ({ [ITEM_ATTRIBUTE]: id, tabIndex: (id === activeId ? 0 : -1) as 0 | -1 }), [activeId]);

  return { toolbarProps: { onKeyDown, onFocus }, itemProps };
}
