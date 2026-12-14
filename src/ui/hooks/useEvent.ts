import { useCallback, useInsertionEffect, useRef } from 'react';

/**
 * Returns a function with a stable identity that always calls the latest `fn`.
 * Use it for callbacks passed to effects or event listeners so they never go stale and never force
 * re-subscription. Do not call the returned function during render.
 */
export function useEvent<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn);
  useInsertionEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: A) => ref.current(...args), []);
}
