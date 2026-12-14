import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_FAVORITES, resetToolsStore, sanitizeToolsPreferences, useToolsStore } from './toolsStore';

const state = () => useToolsStore.getState();

beforeEach(() => {
  resetToolsStore();
  localStorage.clear();
});

describe('toolsStore', () => {
  it('starts with the cross cursor, the default favourites and the bar shown', () => {
    expect(state().cursorMode).toBe('cross');
    expect(state().favorites).toEqual(DEFAULT_FAVORITES);
    expect(state().favoritesBarOpen).toBe(true);
    expect(state().favoritesBarPosition).toBeNull();
  });

  it('toggles favourites and keeps them in catalogue order', () => {
    state().toggleFavorite('trendline');
    expect(state().favorites).not.toContain('trendline');
    state().toggleFavorite('cursor.dot');
    state().toggleFavorite('trendline');
    expect(state().favorites).toEqual(['cursor.cross', 'cursor.dot', 'trendline', 'hline', 'hray', 'fib', 'rect']);
  });

  it('ignores unknown cursor modes and bad positions', () => {
    state().setCursorMode('laser' as never);
    expect(state().cursorMode).toBe('cross');
    state().setCursorMode('eraser');
    expect(state().cursorMode).toBe('eraser');
    state().setFavoritesBarPosition({ x: Number.NaN, y: 4 });
    expect(state().favoritesBarPosition).toBeNull();
    state().setFavoritesBarPosition({ x: 10.4, y: 20.6 });
    expect(state().favoritesBarPosition).toEqual({ x: 10, y: 21 });
  });

  it('repairs persisted preferences', () => {
    const clean = sanitizeToolsPreferences({
      cursorMode: 'nope',
      favorites: ['fib', 'bogus', 'cursor.arrow', 'fib'],
      favoritesBarOpen: 'yes',
      favoritesBarPosition: { x: 'a', y: 1 },
    });
    expect(clean).toMatchObject({ cursorMode: 'cross', favorites: ['cursor.arrow', 'fib'], favoritesBarOpen: true, favoritesBarPosition: null });
    expect(sanitizeToolsPreferences({ groupTools: { lines: 'pitchfork', fib: 'circle' } }).groupTools).toMatchObject({ lines: 'pitchfork', fib: 'fib' });
  });
});
