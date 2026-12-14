/**
 * Minimal CSS colour parsing, only for choosing readable text on a coloured label. Pure.
 * Understands #rgb, #rgba, #rrggbb, #rrggbbaa and rgb()/rgba() with comma or space syntax, which
 * covers everything getComputedStyle returns for the theme tokens and the palette hex values.
 */

/** [r, g, b] in 0..255, or null when the string is not in a supported form. */
export function parseColor(color: string): [number, number, number] | null {
  const s = color.trim().toLowerCase();
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (!/^[0-9a-f]+$/.test(hex)) return null;
    if (hex.length === 3 || hex.length === 4) {
      return [parseInt(hex[0] + hex[0], 16), parseInt(hex[1] + hex[1], 16), parseInt(hex[2] + hex[2], 16)];
    }
    if (hex.length === 6 || hex.length === 8) {
      return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
    }
    return null;
  }
  const m = /^rgba?\(([^)]+)\)$/.exec(s);
  if (!m) return null;
  const parts = m[1].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const rgb: number[] = [];
  for (let i = 0; i < 3; i++) {
    const part = parts[i];
    const n = part.endsWith('%') ? (parseFloat(part) / 100) * 255 : parseFloat(part);
    if (!Number.isFinite(n)) return null;
    rgb.push(Math.min(255, Math.max(0, n)));
  }
  return [rgb[0], rgb[1], rgb[2]];
}

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance (0 = black, 1 = white) of an [r, g, b] triple. */
export function luminance(rgb: readonly [number, number, number]): number {
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

/** WCAG contrast ratio (1..21) between two luminances. */
export function contrastRatio(l1: number, l2: number): number {
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

const contrastCache = new Map<string, string>();

/**
 * Whichever of `a` or `b` reads better on top of `background`. Used to pick label text for
 * up/down/price-line tags from colours the theme already provides. Falls back to `a` when any
 * colour cannot be parsed. Results are memoised.
 */
export function pickContrast(background: string, a: string, b: string): string {
  const key = `${background}|${a}|${b}`;
  const cached = contrastCache.get(key);
  if (cached !== undefined) return cached;
  const bg = parseColor(background);
  const ca = parseColor(a);
  const cb = parseColor(b);
  let result = a;
  if (bg && ca && cb) {
    const l = luminance(bg);
    result = contrastRatio(l, luminance(ca)) >= contrastRatio(l, luminance(cb)) ? a : b;
  }
  if (contrastCache.size > 200) contrastCache.clear();
  contrastCache.set(key, result);
  return result;
}
