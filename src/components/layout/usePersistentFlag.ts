import { useCallback, useState } from 'react';
import { STORAGE_PREFIX } from '../../store';

function read(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : raw === '1';
  } catch {
    return fallback;
  }
}

/**
 * A boolean layout preference of the shell that survives reloads (for example whether the details
 * section of the sidebar is expanded). Stored under the app's storage prefix, so "Reset all data"
 * removes it with everything else. Storage failures are ignored: the flag then lasts for the session.
 */
export function usePersistentFlag(name: string, fallback: boolean): [boolean, (value: boolean) => void] {
  const key = `${STORAGE_PREFIX}shell:${name}`;
  const [value, setValue] = useState(() => read(key, fallback));
  const update = useCallback(
    (next: boolean) => {
      setValue(next);
      try {
        window.localStorage.setItem(key, next ? '1' : '0');
      } catch {
        // Private mode or a full quota: keep the in-memory value.
      }
    },
    [key],
  );
  return [value, update];
}
