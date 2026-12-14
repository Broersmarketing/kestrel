import { useMediaQuery } from './useMediaQuery';

/** Layout class of the viewport: phone < 768px, tablet 768-1199px, desktop >= 1200px. */
export type Breakpoint = 'phone' | 'tablet' | 'desktop';

/** Media query matching phone-sized viewports (the bottom-sheet breakpoint). */
export const PHONE_QUERY = '(max-width: 767px)';

/** Media query matching desktop-sized viewports. */
export const DESKTOP_QUERY = '(min-width: 1200px)';

/**
 * Returns the current layout breakpoint and re-renders when it changes.
 * Where `matchMedia` is unavailable it reports `'desktop'`.
 */
export function useBreakpoint(): Breakpoint {
  const phone = useMediaQuery(PHONE_QUERY, false);
  const desktop = useMediaQuery(DESKTOP_QUERY, true);
  if (phone) return 'phone';
  return desktop ? 'desktop' : 'tablet';
}
