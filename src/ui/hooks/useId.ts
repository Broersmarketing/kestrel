import { useId as useReactId } from 'react';

/**
 * Returns `provided` when given, otherwise a stable generated id that is safe to use in
 * `aria-*` references and CSS selectors.
 */
export function useId(provided?: string): string {
  const generated = useReactId();
  return provided ?? `k${generated.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}
