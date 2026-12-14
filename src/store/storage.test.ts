import { STORAGE_PREFIX, clearPersistedData, createSafeStorage, readRaw, removeRaw, storageKey, writeRaw } from './storage';

interface Sample {
  value: number;
}

beforeEach(() => {
  localStorage.clear();
  clearPersistedData();
});

afterEach(() => {
  vi.restoreAllMocks();
  clearPersistedData();
});

describe('raw access', () => {
  it('prefixes keys', () => {
    expect(STORAGE_PREFIX).toBe('kestrel:');
    expect(storageKey('chart')).toBe('kestrel:chart');
  });

  it('reads and writes through localStorage', () => {
    expect(readRaw('kestrel:a')).toBeNull();
    expect(writeRaw('kestrel:a', 'one')).toBe(true);
    expect(localStorage.getItem('kestrel:a')).toBe('one');
    expect(readRaw('kestrel:a')).toBe('one');
    removeRaw('kestrel:a');
    expect(readRaw('kestrel:a')).toBeNull();
  });

  it('falls back to memory when a write fails, and the newer in-memory value wins on read', () => {
    writeRaw('kestrel:a', 'old');
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(writeRaw('kestrel:a', 'new')).toBe(false);
    expect(localStorage.getItem('kestrel:a')).toBe('old');
    expect(readRaw('kestrel:a')).toBe('new');

    // Once storage accepts writes again the in-memory copy is retired.
    setItem.mockRestore();
    expect(writeRaw('kestrel:a', 'newest')).toBe(true);
    expect(readRaw('kestrel:a')).toBe('newest');
    expect(localStorage.getItem('kestrel:a')).toBe('newest');
  });

  it('skips a write that repeats what this session last wrote', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    expect(writeRaw('kestrel:a', 'same')).toBe(true);
    expect(writeRaw('kestrel:a', 'same')).toBe(true);
    expect(writeRaw('kestrel:a', 'same')).toBe(true);
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(writeRaw('kestrel:a', 'different')).toBe(true);
    expect(writeRaw('kestrel:a', 'same')).toBe(true);
    expect(setItem).toHaveBeenCalledTimes(3);
    expect(readRaw('kestrel:a')).toBe('same');

    // Removing or clearing forgets the remembered value, so the next write goes through.
    removeRaw('kestrel:a');
    expect(writeRaw('kestrel:a', 'same')).toBe(true);
    clearPersistedData();
    expect(writeRaw('kestrel:a', 'same')).toBe(true);
    expect(setItem).toHaveBeenCalledTimes(5);
    expect(localStorage.getItem('kestrel:a')).toBe('same');
  });

  it('retries a write that previously failed even if the value is the same', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(writeRaw('kestrel:a', 'value')).toBe(false);
    expect(writeRaw('kestrel:a', 'value')).toBe(true);
    expect(setItem).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('kestrel:a')).toBe('value');
  });

  it('survives reads and removals that throw', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(readRaw('kestrel:a')).toBeNull();
    expect(() => removeRaw('kestrel:a')).not.toThrow();
  });

  it('works entirely in memory when localStorage is inaccessible', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('disabled');
      },
    });
    try {
      expect(writeRaw('kestrel:a', 'memory')).toBe(false);
      expect(readRaw('kestrel:a')).toBe('memory');
      expect(() => clearPersistedData()).not.toThrow();
      expect(readRaw('kestrel:a')).toBeNull();
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    }
  });
});

describe('clearPersistedData', () => {
  it('removes only kestrel keys, including in-memory ones', () => {
    localStorage.setItem('other-app', '1');
    localStorage.setItem('kestrelish', '1');
    writeRaw('kestrel:a', '1');
    writeRaw('kestrel:b', '2');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    writeRaw('kestrel:c', '3');
    vi.restoreAllMocks();

    clearPersistedData();
    expect(readRaw('kestrel:a')).toBeNull();
    expect(readRaw('kestrel:b')).toBeNull();
    expect(readRaw('kestrel:c')).toBeNull();
    expect(localStorage.getItem('other-app')).toBe('1');
    expect(localStorage.getItem('kestrelish')).toBe('1');
  });
});

describe('createSafeStorage', () => {
  const storage = createSafeStorage<Sample>();

  it('round-trips a versioned value', () => {
    storage.setItem('kestrel:s', { state: { value: 1 }, version: 3 });
    expect(JSON.parse(localStorage.getItem('kestrel:s') ?? '')).toEqual({ state: { value: 1 }, version: 3 });
    expect(storage.getItem('kestrel:s')).toEqual({ state: { value: 1 }, version: 3 });
    storage.removeItem('kestrel:s');
    expect(storage.getItem('kestrel:s')).toBeNull();
  });

  it.each([['not json'], ['{"state":'], ['null'], ['7'], ['"text"'], ['[]'], ['{"version":2}']])(
    'reads %s as nothing stored',
    (raw) => {
      localStorage.setItem('kestrel:s', raw);
      expect(storage.getItem('kestrel:s')).toBeNull();
    },
  );

  it('reports a missing or invalid version as 0 so migrations run', () => {
    localStorage.setItem('kestrel:s', '{"state":{"value":1}}');
    expect(storage.getItem('kestrel:s')).toEqual({ state: { value: 1 }, version: 0 });
    localStorage.setItem('kestrel:s', '{"state":{"value":1},"version":"two"}');
    expect(storage.getItem('kestrel:s')).toEqual({ state: { value: 1 }, version: 0 });
  });

  it('ignores values that cannot be serialised', () => {
    const circular: { state: Sample & { self?: unknown }; version: number } = { state: { value: 1 }, version: 1 };
    circular.state.self = circular;
    expect(() => storage.setItem('kestrel:s', circular)).not.toThrow();
    expect(storage.getItem('kestrel:s')).toBeNull();
  });
});
