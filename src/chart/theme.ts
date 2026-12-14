/**
 * Resolves the chart's colours and fonts from the design tokens (src/styles/tokens.css).
 * Canvas cannot use CSS variables, so each token is applied to a hidden probe element and read
 * back with getComputedStyle, which also resolves nested var() references and normalises the
 * colour syntax.
 */
import type { ChartTheme } from './types';

/**
 * Built-in theme used when a token cannot be resolved (no DOM, a test environment without CSS
 * custom-property support, or the stylesheet not loaded yet). Mirrors the dark tokens.
 */
export const FALLBACK_CHART_THEME: Readonly<ChartTheme> = Object.freeze({
  background: '#0f1113',
  grid: '#1b1e22',
  axisText: '#8c8a85',
  axisLine: '#262a2f',
  crosshair: '#8a8f96',
  labelBackground: '#33383e',
  labelText: '#f2efe9',
  up: '#4cc38a',
  down: '#f0616d',
  volumeUp: 'rgba(76, 195, 138, 0.38)',
  volumeDown: 'rgba(240, 97, 109, 0.38)',
  line: '#e8a33d',
  areaTop: 'rgba(232, 163, 61, 0.28)',
  areaBottom: 'rgba(232, 163, 61, 0)',
  selection: '#f6c36b',
  text: '#ebe8e2',
  textMuted: '#a3a099',
  fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  monoFontFamily: "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
});

type ColorKey = Exclude<keyof ChartTheme, 'fontFamily' | 'monoFontFamily' | 'candles'>;

const COLOR_TOKENS: Record<ColorKey, string> = {
  background: '--chart-bg',
  grid: '--chart-grid',
  axisText: '--chart-axis-text',
  axisLine: '--chart-axis-line',
  crosshair: '--chart-crosshair',
  labelBackground: '--chart-label-bg',
  labelText: '--chart-label-text',
  up: '--chart-up',
  down: '--chart-down',
  volumeUp: '--chart-volume-up',
  volumeDown: '--chart-volume-down',
  line: '--chart-line',
  areaTop: '--chart-area-top',
  areaBottom: '--chart-area-bottom',
  selection: '--chart-selection',
  text: '--text',
  textMuted: '--text-muted',
};

const FONT_TOKENS: Record<'fontFamily' | 'monoFontFamily', string> = {
  fontFamily: '--font-ui',
  monoFontFamily: '--font-mono',
};

/** A computed value is usable when it is non-empty and has no unresolved var() left in it. */
function usable(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim() !== '' && !value.includes('var(');
}

/**
 * Read the current chart theme. Tokens are resolved in the cascade context of `element`
 * (default: the document root), so a chart inside a subtree with its own data-theme gets that
 * subtree's colours. Call again and pass the result to `ChartApi.setTheme` after the theme or
 * palette attribute changes. Never throws: anything that cannot be resolved comes from
 * FALLBACK_CHART_THEME, and without a DOM the fallback theme is returned whole.
 */
export function readChartTheme(element?: HTMLElement): ChartTheme {
  const theme: ChartTheme = { ...FALLBACK_CHART_THEME };
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return theme;
  const host = element ?? document.documentElement;
  if (!host) return theme;

  let probe: HTMLElement | null = null;
  try {
    probe = host.ownerDocument.createElement('span');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none';
    host.appendChild(probe);
    const computed = getComputedStyle(probe);
    const hostComputed = getComputedStyle(host);

    for (const key of Object.keys(COLOR_TOKENS) as ColorKey[]) {
      const token = COLOR_TOKENS[key];
      // An unset or invalid token makes `color` fall back to the inherited text colour, which
      // would silently paint everything in one colour; only trust it when the token is defined.
      if (!usable(hostComputed.getPropertyValue(token))) continue;
      probe.style.color = `var(${token})`;
      const value = computed.color;
      if (usable(value)) theme[key] = value;
    }
    for (const key of Object.keys(FONT_TOKENS) as (keyof typeof FONT_TOKENS)[]) {
      const token = FONT_TOKENS[key];
      if (!usable(hostComputed.getPropertyValue(token))) continue;
      probe.style.fontFamily = `var(${token})`;
      const value = computed.fontFamily;
      if (usable(value)) theme[key] = value;
    }
  } catch {
    // Detached documents or exotic environments: keep whatever was resolved so far.
  } finally {
    probe?.remove();
  }
  return theme;
}
