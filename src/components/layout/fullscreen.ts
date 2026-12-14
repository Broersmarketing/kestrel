/**
 * Full-screen mode for the whole workspace (the browser hides its own interface), with a hook that
 * follows the state, including when the user leaves with Escape.
 */
import { useSyncExternalStore } from 'react';
import { toast } from '../../ui';

/** True when the browser offers full-screen mode for the page. */
export function fullscreenSupported(): boolean {
  return typeof document !== 'undefined' && typeof document.documentElement.requestFullscreen === 'function' && document.fullscreenEnabled !== false;
}

function isFullscreen(): boolean {
  return typeof document !== 'undefined' && document.fullscreenElement !== null && document.fullscreenElement !== undefined;
}

function subscribe(onChange: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  document.addEventListener('fullscreenchange', onChange);
  return () => document.removeEventListener('fullscreenchange', onChange);
}

/** Hook: whether the page is in full-screen mode now. */
export function useFullscreen(): boolean {
  return useSyncExternalStore(subscribe, isFullscreen, () => false);
}

/** Enters full-screen mode, or leaves it. */
export function toggleFullscreen(): void {
  if (!fullscreenSupported()) {
    toast({ id: 'fullscreen', tone: 'warn', title: 'Full screen is not available', description: 'This browser does not let the page fill the screen.' });
    return;
  }
  const request = isFullscreen() ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  request.catch(() => {
    toast({ id: 'fullscreen', tone: 'warn', title: 'Full screen was blocked', description: 'The browser refused to switch to full screen.' });
  });
}
