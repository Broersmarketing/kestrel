/**
 * Persistence plumbing for every Kestrel store.
 *
 * All keys live under the `kestrel:` prefix in localStorage. Access is wrapped so the app keeps
 * working when storage is unavailable (private mode, blocked cookies), full (quota exceeded) or
 * contains garbage: reads fall back to defaults and writes fall back to an in-memory map for the
 * rest of the session. Nothing in this module throws.
 */
import type { PersistStorage, StorageValue } from 'zustand/middleware';
import { isRecord } from './validate';

/** Prefix of every key this app writes. */
export const STORAGE_PREFIX = 'kestrel:';

/** The full key for a store, e.g. `storageKey('watchlists')` -> 'kestrel:watchlists'. */
export function storageKey(name: string): string {
  return `${STORAGE_PREFIX}${name}`;
}

/** Values whose localStorage write failed; they shadow (stale) localStorage for this session. */
const memory = new Map<string, string>();

/**
 * The string this session last wrote to localStorage per key. Stores persist after EVERY update,
 * including ones that only touch ephemeral fields, so most writes repeat the previous payload;
 * remembering it lets `writeRaw` skip those synchronous storage writes.
 */
const lastWritten = new Map<string, string>();

function browserStorage(): Storage | null {
  try {
    const storage = globalThis.localStorage;
    return storage ?? null;
  } catch {
    return null;
  }
}

/**
 * Reads a raw string. A value held in the in-memory fallback wins, because it is newer than
 * whatever a failed write left in localStorage. Returns null when absent or unreadable.
 */
export function readRaw(key: string): string | null {
  const shadow = memory.get(key);
  if (shadow !== undefined) return shadow;
  try {
    return browserStorage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/**
 * Writes a raw string. Returns true when it is in localStorage, false when it had to be kept in
 * memory only (storage missing, write blocked or quota exceeded). Writing the value this session
 * already wrote under `key` is skipped (and reported as true).
 */
export function writeRaw(key: string, value: string): boolean {
  if (lastWritten.get(key) === value) return true;
  try {
    const storage = browserStorage();
    if (storage) {
      storage.setItem(key, value);
      memory.delete(key);
      lastWritten.set(key, value);
      return true;
    }
  } catch {
    // Fall through to the in-memory copy.
  }
  lastWritten.delete(key);
  memory.set(key, value);
  return false;
}

/** Removes a key from both localStorage and the in-memory fallback. */
export function removeRaw(key: string): void {
  memory.delete(key);
  lastWritten.delete(key);
  try {
    browserStorage()?.removeItem(key);
  } catch {
    // Nothing to remove if storage is unavailable.
  }
}

/**
 * Removes every `kestrel:*` key (localStorage and in-memory fallback). Keys belonging to other
 * apps on the same origin are left alone.
 */
export function clearPersistedData(): void {
  for (const key of Array.from(memory.keys())) {
    if (key.startsWith(STORAGE_PREFIX)) memory.delete(key);
  }
  for (const key of Array.from(lastWritten.keys())) {
    if (key.startsWith(STORAGE_PREFIX)) lastWritten.delete(key);
  }
  try {
    const storage = browserStorage();
    if (!storage) return;
    const doomed: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key !== null && key.startsWith(STORAGE_PREFIX)) doomed.push(key);
    }
    for (const key of doomed) storage.removeItem(key);
  } catch {
    // Storage unavailable: the in-memory copy is already cleared.
  }
}

/**
 * Storage adapter for zustand's `persist` middleware.
 *  - Corrupt JSON, a non-object payload or a payload without a `state` field reads as "nothing
 *    stored" (null), so the store starts from defaults instead of throwing during hydration.
 *  - A missing or non-numeric `version` is reported as version 0 so the store's migrations run.
 *  - Values that cannot be serialised or written are dropped or kept in memory; never thrown.
 * The `state` it returns is still untrusted: each store validates it field by field in `merge`.
 */
export function createSafeStorage<S>(): PersistStorage<S> {
  return {
    getItem(name: string): StorageValue<S> | null {
      const raw = readRaw(name);
      if (raw === null) return null;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return null;
      }
      if (!isRecord(parsed) || !('state' in parsed)) return null;
      const version =
        typeof parsed.version === 'number' && Number.isFinite(parsed.version) ? parsed.version : 0;
      return { state: parsed.state as S, version };
    },
    setItem(name: string, value: StorageValue<S>): void {
      let serialised: string;
      try {
        serialised = JSON.stringify(value);
      } catch {
        return;
      }
      writeRaw(name, serialised);
    },
    removeItem(name: string): void {
      removeRaw(name);
    },
  };
}
