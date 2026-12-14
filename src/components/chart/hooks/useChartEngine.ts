import { useEffect } from 'react';
import type { RefObject } from 'react';
import { createChart, readChartTheme } from '../../../chart';
import { useChartStore } from '../../../store';
import { monotonicNow as now } from '../viewStore';
import type { ChartViewStore } from '../viewStore';

/** A pan, zoom or key press this recent counts as the cause of a viewport change. */
const GESTURE_WINDOW_MS = 600;
const VIEW_KEYS: ReadonlySet<string> = new Set(['+', '=', '-', '_', 'Home', 'End', '0', 'r', 'R', 'ArrowLeft', 'ArrowRight']);


function focusVisible(element: Element): boolean {
  try {
    return element.matches(':focus-visible');
  } catch {
    return true; // no :focus-visible support: assume the keyboard
  }
}

/**
 * Owns the engine's lifecycle for one ChartArea.
 *
 * - Creates the chart inside `hostRef` once and destroys it on unmount (safe under StrictMode's
 *   mount / unmount / mount: every run builds a fresh engine and tears its own one down).
 * - Mirrors engine events (layout, crosshair, viewport) into the view store.
 * - Re-reads the theme tokens whenever `data-theme` or `data-palette` on `<html>` changes or the
 *   system colour scheme flips.
 * - Re-measures when the chart becomes visible again (a hidden phone view, a hidden tab).
 * - Clears the active range preset once the user pans or zooms by hand.
 */
export function useChartEngine(store: ChartViewStore, hostRef: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const config = useChartStore.getState();
    const theme = readChartTheme(host);
    const chart = createChart(host, {
      theme,
      chartType: config.chartType,
      showVolume: config.showVolume,
      magnet: config.magnet,
      ariaLabel: 'Price chart',
    });

    let gestureAt = Number.NEGATIVE_INFINITY;
    const markGesture = (): void => {
      gestureAt = now();
    };
    const onPointerMove = (event: PointerEvent): void => {
      if (event.buttons !== 0) markGesture();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (VIEW_KEYS.has(event.key)) markGesture();
    };
    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target;
      store.setState({ keyboardFocus: target instanceof Element && target.getAttribute('role') === 'application' && focusVisible(target) });
    };
    const onFocusOut = (): void => {
      if (store.getState().keyboardFocus) store.setState({ keyboardFocus: false });
    };
    host.addEventListener('wheel', markGesture, { passive: true, capture: true });
    host.addEventListener('pointermove', onPointerMove, { passive: true, capture: true });
    host.addEventListener('dblclick', markGesture, { passive: true, capture: true });
    host.addEventListener('keydown', onKeyDown, { capture: true });
    host.addEventListener('focusin', onFocusIn);
    host.addEventListener('focusout', onFocusOut);

    const offs = [
      chart.on('layout', (layout) => store.setState({ layout })),
      chart.on('crosshair', (crosshair) => store.setState({ crosshair })),
      chart.on('visibleRange', (range) => {
        if (store.getState().atRealtime !== range.atRealtime) store.setState({ atRealtime: range.atRealtime });
        // Only a gesture made after the last preset was applied counts as "by hand".
        const byHand = gestureAt > store.getState().presetAppliedAt && now() - gestureAt <= GESTURE_WINDOW_MS;
        if (byHand) useChartStore.getState().clearActiveRangePreset();
      }),
    ];

    const applyTheme = (): void => {
      const next = readChartTheme(host);
      chart.setTheme(next);
      store.setState({ theme: next });
    };
    const root = document.documentElement;
    const themeObserver = typeof MutationObserver === 'function' ? new MutationObserver(applyTheme) : null;
    themeObserver?.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-palette'] });
    const scheme = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    scheme?.addEventListener('change', applyTheme);

    // Shown again after `display: none` / `hidden`, or after the tab was in the background.
    const remeasure = (): void => chart.resize();
    const visibility =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) remeasure();
          })
        : null;
    visibility?.observe(host);
    const sizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(remeasure) : null;
    sizeObserver?.observe(host);
    const onVisibilityChange = (): void => {
      if (!document.hidden) remeasure();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    store.setState({ chart, theme, layout: chart.getLayout(), crosshair: null, atRealtime: true });

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      sizeObserver?.disconnect();
      visibility?.disconnect();
      scheme?.removeEventListener('change', applyTheme);
      themeObserver?.disconnect();
      for (const off of offs) off();
      host.removeEventListener('wheel', markGesture, { capture: true });
      host.removeEventListener('pointermove', onPointerMove, { capture: true });
      host.removeEventListener('dblclick', markGesture, { capture: true });
      host.removeEventListener('keydown', onKeyDown, { capture: true });
      host.removeEventListener('focusin', onFocusIn);
      host.removeEventListener('focusout', onFocusOut);
      chart.destroy();
      store.setState({ chart: null, layout: null, crosshair: null, keyboardFocus: false });
    };
  }, [store, hostRef]);
}
