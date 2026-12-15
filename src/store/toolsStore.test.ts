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

  it('remembers where the drawing toolbar was moved to, and forgets it on request', () => {
    expect(state().drawingToolbarPosition).toBeNull();
    state().setDrawingToolbarPosition({ x: Number.POSITIVE_INFINITY, y: 4 });
    expect(state().drawingToolbarPosition).toBeNull();
    state().setDrawingToolbarPosition({ x: 40.2, y: 60.7 });
    expect(state().drawingToolbarPosition).toEqual({ x: 40, y: 61 });
    expect(JSON.parse(localStorage.getItem('kestrel:tools') ?? '{}').state.drawingToolbarPosition).toEqual({ x: 40, y: 61 });
    expect(sanitizeToolsPreferences({ drawingToolbarPosition: { x: 'a', y: 1 } }).drawingToolbarPosition).toBeNull();
    state().setDrawingToolbarPosition(null);
    expect(state().drawingToolbarPosition).toBeNull();
  });

  it('remembers staying in drawing mode and locking all drawings', () => {
    expect(state().keepDrawing).toBe(false);
    expect(state().lockAllDrawings).toBe(false);
    state().toggleKeepDrawing();
    state().toggleLockAllDrawings();
    expect(state().keepDrawing).toBe(true);
    expect(state().lockAllDrawings).toBe(true);
    const stored = JSON.parse(localStorage.getItem('kestrel:tools') ?? '{}') as { state?: Record<string, unknown> };
    expect(stored.state).toMatchObject({ keepDrawing: true, lockAllDrawings: true });
    state().toggleKeepDrawing();
    expect(state().keepDrawing).toBe(false);
    expect(sanitizeToolsPreferences({ keepDrawing: 'yes', lockAllDrawings: 1 })).toMatchObject({ keepDrawing: false, lockAllDrawings: false });
    expect(sanitizeToolsPreferences({ keepDrawing: true, lockAllDrawings: true })).toMatchObject({ keepDrawing: true, lockAllDrawings: true });
  });

  it('remembers the last tool of a group, but not the measure and zoom tools', () => {
    state().rememberGroupTool('crossLine');
    expect(state().groupTools.lines).toBe('crossLine');
    const before = state().groupTools;
    state().rememberGroupTool('measure');
    state().rememberGroupTool('zoomArea');
    expect(state().groupTools).toEqual(before);
  });

  it('can favour the measure and zoom tools', () => {
    state().toggleFavorite('measure');
    state().toggleFavorite('zoomArea');
    expect(state().favorites).toContain('measure');
    expect(state().favorites).toContain('zoomArea');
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
