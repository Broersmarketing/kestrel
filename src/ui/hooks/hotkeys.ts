/**
 * Pure hotkey parsing and matching, shared by `useHotkeys` and by `Kbd` for display.
 *
 * Combo syntax: modifiers and one key joined by '+', case-insensitive, e.g. 'mod+k', 'shift+/',
 * 'alt+arrowup', 'escape', '?'. `mod` means Command on Apple platforms and Control elsewhere.
 */

/** A parsed hotkey combo. */
export interface ParsedHotkey {
  key: string;
  mod: boolean;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
}

/** The subset of KeyboardEvent that matching needs (makes the matcher easy to test). */
export interface HotkeyEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

const KEY_ALIASES: Record<string, string> = {
  esc: 'escape',
  return: 'enter',
  space: ' ',
  spacebar: ' ',
  up: 'arrowup',
  down: 'arrowdown',
  left: 'arrowleft',
  right: 'arrowright',
  del: 'delete',
  plus: '+',
  comma: ',',
  period: '.',
  slash: '/',
};

const CODE_KEYS: Record<string, string> = {
  Slash: '/',
  Backslash: '\\',
  Comma: ',',
  Period: '.',
  Minus: '-',
  Equal: '=',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backquote: '`',
  Space: ' ',
};

/** True on macOS / iOS, where `mod` maps to the Command key. */
export function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const source = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`;
  return /Mac|iPhone|iPad|iPod/i.test(source);
}

/**
 * Parses a combo string such as `'mod+shift+k'`. Unknown modifiers are treated as the key.
 * A combo that is just `'+'` (or ends with `'++'`) means the plus key.
 */
export function parseHotkey(combo: string): ParsedHotkey {
  const parsed: ParsedHotkey = { key: '', mod: false, ctrl: false, meta: false, alt: false, shift: false };
  let text = combo.trim().toLowerCase();
  if (text === '+' || text.endsWith('++')) {
    parsed.key = '+';
    text = text.slice(0, -1);
  }
  for (const part of text.split('+')) {
    const token = part.trim();
    if (!token) continue;
    if (token === 'mod') parsed.mod = true;
    else if (token === 'ctrl' || token === 'control') parsed.ctrl = true;
    else if (token === 'meta' || token === 'cmd' || token === 'command') parsed.meta = true;
    else if (token === 'alt' || token === 'option') parsed.alt = true;
    else if (token === 'shift') parsed.shift = true;
    else parsed.key = KEY_ALIASES[token] ?? token;
  }
  return parsed;
}

function keyFromCode(code: string | undefined): string | null {
  if (!code) return null;
  if (code.startsWith('Key') && code.length === 4) return code.slice(3).toLowerCase();
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  return CODE_KEYS[code] ?? null;
}

/**
 * Tests a keyboard event against a parsed combo.
 * - Control, Meta and Alt must match exactly.
 * - Shift must match exactly, except for a bare symbol key such as `'?'` or `'+'`, which is
 *   matched by the produced character regardless of Shift.
 * - When the combo includes Shift or Alt the physical key (`event.code`) is also accepted, so
 *   `'shift+/'` matches even though the produced character is `'?'`.
 */
export function matchesHotkey(event: HotkeyEventLike, hotkey: ParsedHotkey, apple = isApplePlatform()): boolean {
  if (!hotkey.key) return false;
  const wantCtrl = hotkey.ctrl || (hotkey.mod && !apple);
  const wantMeta = hotkey.meta || (hotkey.mod && apple);
  if (event.ctrlKey !== wantCtrl || event.metaKey !== wantMeta || event.altKey !== hotkey.alt) return false;

  const isSymbol = hotkey.key.length === 1 && !/[a-z0-9 ]/.test(hotkey.key);
  const shiftAgnostic = isSymbol && !hotkey.shift;
  if (!shiftAgnostic && event.shiftKey !== hotkey.shift) return false;

  if (event.key.toLowerCase() === hotkey.key) return true;
  if (hotkey.shift || hotkey.alt) return keyFromCode(event.code) === hotkey.key;
  return false;
}

const KEY_LABELS: Record<string, string> = {
  escape: 'Esc',
  enter: 'Enter',
  ' ': 'Space',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  delete: 'Del',
  backspace: 'Backspace',
  tab: 'Tab',
  home: 'Home',
  end: 'End',
  pageup: 'PgUp',
  pagedown: 'PgDn',
};

/**
 * Splits a combo into display labels for the current platform:
 * `'mod+k'` -> `['⌘', 'K']` on Apple platforms and `['Ctrl', 'K']` elsewhere.
 */
export function formatHotkey(combo: string, apple = isApplePlatform()): string[] {
  const parsed = parseHotkey(combo);
  const out: string[] = [];
  if (parsed.ctrl || (parsed.mod && !apple)) out.push(apple ? '⌃' : 'Ctrl');
  if (parsed.alt) out.push(apple ? '⌥' : 'Alt');
  if (parsed.shift) out.push(apple ? '⇧' : 'Shift');
  if (parsed.meta || (parsed.mod && apple)) out.push(apple ? '⌘' : 'Meta');
  if (parsed.key) {
    const label = KEY_LABELS[parsed.key] ?? (parsed.key.length === 1 ? parsed.key.toUpperCase() : parsed.key.charAt(0).toUpperCase() + parsed.key.slice(1));
    out.push(label);
  }
  return out;
}

/**
 * Converts a combo to the `aria-keyshortcuts` format: `'mod+k'` -> `'Meta+K'` / `'Control+K'`.
 */
export function ariaKeyShortcut(combo: string, apple = isApplePlatform()): string {
  const parsed = parseHotkey(combo);
  const out: string[] = [];
  if (parsed.ctrl || (parsed.mod && !apple)) out.push('Control');
  if (parsed.alt) out.push('Alt');
  if (parsed.shift) out.push('Shift');
  if (parsed.meta || (parsed.mod && apple)) out.push('Meta');
  if (parsed.key) {
    const key = parsed.key === ' ' ? 'Space' : parsed.key.length === 1 ? parsed.key.toUpperCase() : parsed.key.charAt(0).toUpperCase() + parsed.key.slice(1);
    out.push(key);
  }
  return out.join('+');
}
