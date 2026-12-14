/**
 * Test helper: replaces `window.matchMedia` (absent in jsdom) with a controllable viewport, so
 * `useBreakpoint` and the kit's own media queries all see the same width. Never imported by
 * application code.
 */
import { act } from '@testing-library/react';

type Listener = (event: { matches: boolean; media: string }) => void;

const WIDTHS = { phone: 390, tablet: 900, desktop: 1440 } as const;

/** A viewport class the fake can switch to. */
export type FakeViewport = keyof typeof WIDTHS;

function matches(query: string, width: number): boolean {
  const max = /max-width:\s*(\d+)px/.exec(query);
  const min = /min-width:\s*(\d+)px/.exec(query);
  if (!max && !min) return false;
  if (max && width > Number(max[1])) return false;
  if (min && width < Number(min[1])) return false;
  return true;
}

/**
 * Installs the fake and returns its controls: `set` switches the viewport (inside `act`, so
 * subscribed components re-render) and `restore` puts the original `matchMedia` back.
 */
export function installViewport(initial: FakeViewport): { set: (viewport: FakeViewport) => void; restore: () => void } {
  const original = window.matchMedia;
  let width: number = WIDTHS[initial];
  const listeners = new Map<string, Set<Listener>>();

  window.matchMedia = ((query: string) => {
    const set = listeners.get(query) ?? new Set<Listener>();
    listeners.set(query, set);
    return {
      media: query,
      get matches() {
        return matches(query, width);
      },
      onchange: null,
      addEventListener: (_type: string, listener: Listener) => set.add(listener),
      removeEventListener: (_type: string, listener: Listener) => set.delete(listener),
      addListener: (listener: Listener) => set.add(listener),
      removeListener: (listener: Listener) => set.delete(listener),
      dispatchEvent: () => true,
    };
  }) as unknown as typeof window.matchMedia;

  return {
    set(viewport) {
      act(() => {
        width = WIDTHS[viewport];
        listeners.forEach((set, query) => set.forEach((listener) => listener({ matches: matches(query, width), media: query })));
      });
    },
    restore() {
      window.matchMedia = original;
    },
  };
}
