import { ariaKeyShortcut, formatHotkey, matchesHotkey, parseHotkey } from './hotkeys';
import type { HotkeyEventLike } from './hotkeys';

function key(init: Partial<HotkeyEventLike> & { key: string }): HotkeyEventLike {
  return { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...init };
}

describe('parseHotkey', () => {
  it('parses modifiers and aliases', () => {
    expect(parseHotkey('Mod+Shift+K')).toEqual({ key: 'k', mod: true, ctrl: false, meta: false, alt: false, shift: true });
    expect(parseHotkey('esc').key).toBe('escape');
    expect(parseHotkey('space').key).toBe(' ');
    expect(parseHotkey('alt+up')).toMatchObject({ key: 'arrowup', alt: true });
  });

  it('understands the plus key', () => {
    expect(parseHotkey('+').key).toBe('+');
    expect(parseHotkey('mod++')).toMatchObject({ key: '+', mod: true });
  });
});

describe('matchesHotkey', () => {
  it('maps mod to Command on Apple platforms and Control elsewhere', () => {
    const combo = parseHotkey('mod+k');
    expect(matchesHotkey(key({ key: 'k', metaKey: true }), combo, true)).toBe(true);
    expect(matchesHotkey(key({ key: 'k', ctrlKey: true }), combo, true)).toBe(false);
    expect(matchesHotkey(key({ key: 'k', ctrlKey: true }), combo, false)).toBe(true);
    expect(matchesHotkey(key({ key: 'k', metaKey: true }), combo, false)).toBe(false);
  });

  it('requires modifiers to match exactly', () => {
    const combo = parseHotkey('k');
    expect(matchesHotkey(key({ key: 'k' }), combo, false)).toBe(true);
    expect(matchesHotkey(key({ key: 'K', shiftKey: true }), combo, false)).toBe(false);
    expect(matchesHotkey(key({ key: 'k', ctrlKey: true }), combo, false)).toBe(false);
    expect(matchesHotkey(key({ key: 'k', altKey: true }), combo, false)).toBe(false);
  });

  it('matches shift+/ through the physical key', () => {
    const combo = parseHotkey('shift+/');
    expect(matchesHotkey(key({ key: '?', code: 'Slash', shiftKey: true }), combo, false)).toBe(true);
    expect(matchesHotkey(key({ key: '/', code: 'Slash' }), combo, false)).toBe(false);
  });

  it('matches bare symbols regardless of shift', () => {
    expect(matchesHotkey(key({ key: '?', shiftKey: true }), parseHotkey('?'), false)).toBe(true);
    expect(matchesHotkey(key({ key: '+', shiftKey: true }), parseHotkey('+'), false)).toBe(true);
  });

  it('matches named keys', () => {
    expect(matchesHotkey(key({ key: 'Escape' }), parseHotkey('escape'), false)).toBe(true);
    expect(matchesHotkey(key({ key: 'ArrowLeft' }), parseHotkey('left'), false)).toBe(true);
    expect(matchesHotkey(key({ key: ' ' }), parseHotkey('space'), false)).toBe(true);
  });

  it('never matches an empty combo', () => {
    expect(matchesHotkey(key({ key: '' }), parseHotkey(''), false)).toBe(false);
  });
});

describe('formatting', () => {
  it('labels keys per platform', () => {
    expect(formatHotkey('mod+k', true)).toEqual(['⌘', 'K']);
    expect(formatHotkey('mod+k', false)).toEqual(['Ctrl', 'K']);
    expect(formatHotkey('mod+shift+z', false)).toEqual(['Ctrl', 'Shift', 'Z']);
    expect(formatHotkey('escape', false)).toEqual(['Esc']);
    expect(formatHotkey('alt+arrowup', true)).toEqual(['⌥', '↑']);
  });

  it('builds aria-keyshortcuts values', () => {
    expect(ariaKeyShortcut('mod+k', false)).toBe('Control+K');
    expect(ariaKeyShortcut('mod+k', true)).toBe('Meta+K');
    expect(ariaKeyShortcut('delete', false)).toBe('Delete');
  });
});
