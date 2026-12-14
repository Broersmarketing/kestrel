import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * The element floating UI (popovers, menus, tooltips) should portal into. `null` means
 * `document.body`. Dialog and Drawer provide their own `<dialog>` element here, because content
 * outside an open modal dialog is inert and painted underneath it.
 */
export const PortalContainerContext = createContext<HTMLElement | null>(null);

/** Reads the nearest portal container, falling back to `document.body` (null during SSR). */
export function usePortalContainer(): HTMLElement | null {
  const fromContext = useContext(PortalContainerContext);
  if (fromContext) return fromContext;
  return typeof document === 'undefined' ? null : document.body;
}

/** Props for {@link Portal}. */
export interface PortalProps {
  children: ReactNode;
  /** Explicit target; overrides the context container. */
  container?: HTMLElement | null;
}

/**
 * Renders children into the nearest portal container (the enclosing modal, else `document.body`).
 * Renders nothing when no document is available.
 */
export function Portal({ children, container }: PortalProps): ReactNode {
  const fallback = usePortalContainer();
  const target = container ?? fallback;
  return target ? createPortal(children, target) : null;
}
