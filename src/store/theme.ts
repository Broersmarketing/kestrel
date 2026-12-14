/**
 * Applies the theme and palette preferences to the document: `data-theme` and `data-palette` on
 * <html> (the design tokens key off them), plus the `color-scheme` and `theme-color` meta tags so
 * native form controls, scrollbars and the browser chrome match.
 */
import { useSyncExternalStore } from 'react';
import type { ThemePreference } from './uiStore';
import { useUiStore } from './uiStore';

/** A concrete theme, after 'system' has been resolved. */
export type ResolvedTheme = 'dark' | 'light';

const DARK_QUERY = '(prefers-color-scheme: dark)';
/** Used for the browser-chrome colour only when the `--bg-app` token cannot be read (no stylesheet). */
const CHROME_FALLBACK: Record<ResolvedTheme, string> = { dark: '#0d0e10', light: '#efece6' };

function darkQuery(): MediaQueryList | null {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(DARK_QUERY) : null;
  } catch {
    return null;
  }
}

/** Whether the operating system asks for a dark scheme. True (the app default) when it cannot be queried. */
export function systemPrefersDark(): boolean {
  const query = darkQuery();
  return query ? query.matches : true;
}

/** Resolves a theme preference to a concrete theme; 'system' follows `prefersDark`. */
export function resolveTheme(preference: ThemePreference, prefersDark: boolean): ResolvedTheme {
  if (preference === 'light' || preference === 'dark') return preference;
  return prefersDark ? 'dark' : 'light';
}

function subscribeSystemTheme(onChange: () => void): () => void {
  const query = darkQuery();
  if (!query) return () => {};
  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }
  // Older engines only implement the deprecated listener API.
  query.addListener(onChange);
  return () => query.removeListener(onChange);
}

function setMeta(name: string, content: string): void {
  let meta = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = name;
    document.head.appendChild(meta);
  }
  if (meta.content !== content) meta.content = content;
}

function writeTheme(): void {
  if (typeof document === 'undefined') return;
  const { theme, palette } = useUiStore.getState();
  const resolved = resolveTheme(theme, systemPrefersDark());
  const root = document.documentElement;
  if (root.getAttribute('data-theme') !== resolved) root.setAttribute('data-theme', resolved);
  if (root.getAttribute('data-palette') !== palette) root.setAttribute('data-palette', palette);
  setMeta('color-scheme', resolved);
  let chrome = '';
  try {
    chrome = getComputedStyle(root).getPropertyValue('--bg-app').trim();
  } catch {
    chrome = '';
  }
  setMeta('theme-color', chrome !== '' ? chrome : CHROME_FALLBACK[resolved]);
}

/**
 * Applies the current theme and palette to the document NOW, then keeps the document in sync:
 * it re-applies whenever the preference changes in the store and, while the preference is
 * 'system', whenever the operating system switches scheme. Returns a function that stops the
 * syncing (the attributes already written stay in place). Safe to call when there is no DOM.
 */
export function applyTheme(): () => void {
  writeTheme();
  const stopStore = useUiStore.subscribe((state, previous) => {
    if (state.theme !== previous.theme || state.palette !== previous.palette) writeTheme();
  });
  const stopSystem = subscribeSystemTheme(writeTheme);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    stopStore();
    stopSystem();
  };
}

/**
 * Hook: the concrete theme in effect ('system' resolved, and re-resolved live when the operating
 * system switches). The canvas chart uses it to rebuild its colours from the design tokens.
 */
export function useResolvedTheme(): ResolvedTheme {
  const preference = useUiStore((state) => state.theme);
  const prefersDark = useSyncExternalStore(subscribeSystemTheme, systemPrefersDark, () => true);
  return resolveTheme(preference, prefersDark);
}
