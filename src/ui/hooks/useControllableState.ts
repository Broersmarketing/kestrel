import { useState } from 'react';
import { useEvent } from './useEvent';

/** Options for {@link useControllableState}. */
export interface ControllableStateOptions<T> {
  /** Controlled value. When not `undefined` the hook never stores state itself. */
  value?: T;
  /** Initial value used while uncontrolled. */
  defaultValue: T;
  /** Called whenever the value changes (in both modes). Not called when the value is unchanged. */
  onChange?: (value: T) => void;
}

/**
 * State that can be owned by the parent (`value` + `onChange`) or by the component itself
 * (`defaultValue`). Returns `[value, setValue]`; `setValue` accepts a value or an updater and has
 * a stable identity.
 */
export function useControllableState<T>(
  options: ControllableStateOptions<T>,
): [T, (next: T | ((previous: T) => T)) => void] {
  const { value, defaultValue, onChange } = options;
  const [inner, setInner] = useState<T>(defaultValue);
  const controlled = value !== undefined;
  const current = controlled ? value : inner;

  const set = useEvent((next: T | ((previous: T) => T)) => {
    const resolved = typeof next === 'function' ? (next as (previous: T) => T)(current) : next;
    if (!controlled) setInner(resolved);
    if (!Object.is(resolved, current)) onChange?.(resolved);
  });

  return [current, set];
}
