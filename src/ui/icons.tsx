/**
 * Kestrel icon drawings. Every glyph is drawn for this project on a 24x24 grid with a 1.6 stroke
 * and round caps/joins; none are taken from an existing icon set.
 * Dots are zero-length strokes (`h.01`) so they inherit the round cap.
 */
import type { ReactNode } from 'react';

/** Every icon name, in a stable order (used by the gallery and by tests). */
export const ICON_NAMES = [
  'search',
  'plus',
  'minus',
  'close',
  'check',
  'chevron-down',
  'chevron-up',
  'chevron-left',
  'chevron-right',
  'more',
  'star',
  'star-filled',
  'trash',
  'edit',
  'sliders',
  'eye',
  'eye-off',
  'lock',
  'unlock',
  'sun',
  'moon',
  'contrast',
  'layout',
  'save',
  'copy',
  'undo',
  'redo',
  'zoom-in',
  'zoom-out',
  'fit',
  'jump-latest',
  'cursor',
  'trendline',
  'ray',
  'hline',
  'vline',
  'rect',
  'fib',
  'magnet',
  'chart-candles',
  'chart-hollow',
  'chart-bars',
  'chart-line',
  'chart-area',
  'indicator',
  'list',
  'info',
  'trade',
  'chart',
  'grip',
  'arrow-up',
  'arrow-down',
  'keyboard',
  'warning',
  'flask',
  'refresh',
  'menu',
  'panel-right',
  'panel-bottom',
  'clock',
  'wallet',
  'bell',
  'external',
] as const;

/** Name of an icon in the Kestrel set. */
export type IconName = (typeof ICON_NAMES)[number];

const STAR = 'M12 4l2.12 5.59 5.96.28-4.66 3.74L17 19.38 12 16.1l-5 3.28 1.58-5.77-4.66-3.74 5.96-.28z';
const EYE = 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z';
const FILL = { fill: 'currentColor' } as const;

/** SVG children for each icon. Rendered inside the `<svg>` that {@link Icon} provides. */
export const ICON_SHAPES: Record<IconName, ReactNode> = {
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15 15l5 5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  'chevron-down': <path d="M6 9.5l6 6 6-6" />,
  'chevron-up': <path d="M6 14.5l6-6 6 6" />,
  'chevron-left': <path d="M14.5 6l-6 6 6 6" />,
  'chevron-right': <path d="M9.5 6l6 6-6 6" />,
  more: <path d="M5.5 12h.01M12 12h.01M18.5 12h.01" strokeWidth="2.6" />,
  star: <path d={STAR} />,
  'star-filled': <path d={STAR} {...FILL} />,
  trash: <path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7M10.5 11v5M13.5 11v5" />,
  edit: <path d="M5 19l1-4L16.5 4.5l3 3L9 18l-4 1zM14.5 6.5l3 3" />,
  sliders: (
    <>
      <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="17" cy="17" r="2" />
    </>
  ),
  eye: (
    <>
      <path d={EYE} />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  'eye-off': (
    <>
      <path d={EYE} />
      <circle cx="12" cy="12" r="2.8" />
      <path d="M4.5 4.5l15 15" />
    </>
  ),
  lock: (
    <>
      <rect x="5.5" y="10.5" width="13" height="9.5" rx="2" />
      <path d="M8.5 10.5V8a3.5 3.5 0 017 0v2.5M12 14.2v2.2" />
    </>
  ),
  unlock: (
    <>
      <rect x="5.5" y="10.5" width="13" height="9.5" rx="2" />
      <path d="M8.5 10.5V8a3.5 3.5 0 016.8-1.2M12 14.2v2.2" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="3.8" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.5 1.5M16.9 16.9l1.5 1.5M5.6 18.4l1.5-1.5M16.9 7.1l1.5-1.5" />
    </>
  ),
  moon: <path d="M19.5 14.5A8 8 0 019.5 4.5a8 8 0 1010 10z" />,
  contrast: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5a8.5 8.5 0 010 17z" {...FILL} />
    </>
  ),
  layout: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M3.5 9.5h17M9.5 9.5v10" />
    </>
  ),
  save: <path d="M5 4.5h11l3 3v12H5zM8.5 4.5v4.5h6V4.5M8 19.5v-6h8v6" />,
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
      <path d="M15.5 8.5V6A1.5 1.5 0 0014 4.5H6A1.5 1.5 0 004.5 6v8A1.5 1.5 0 006 15.5h2.5" />
    </>
  ),
  undo: <path d="M8 5L4 9l4 4M4 9h10a5.5 5.5 0 010 11H9" />,
  redo: <path d="M16 5l4 4-4 4M20 9H10a5.5 5.5 0 000 11h5" />,
  'zoom-in': (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15 15l5 5M10.5 8v5M8 10.5h5" />
    </>
  ),
  'zoom-out': (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15 15l5 5M8 10.5h5" />
    </>
  ),
  fit: (
    <path d="M4 9V5.5A1.5 1.5 0 015.5 4H9M15 4h3.5A1.5 1.5 0 0120 5.5V9M20 15v3.5a1.5 1.5 0 01-1.5 1.5H15M9 20H5.5A1.5 1.5 0 014 18.5V15" />
  ),
  'jump-latest': <path d="M4.5 6.5L10 12l-5.5 5.5M11 6.5l5.5 5.5-5.5 5.5M20 5.5v13" />,
  cursor: <path d="M6 3.5l12.5 9-5.6 1.1 3.2 6-2.3 1.2-3.2-6L6 18.5z" />,
  trendline: (
    <>
      <circle cx="5.5" cy="17.5" r="2" />
      <circle cx="18.5" cy="6.5" r="2" />
      <path d="M7 16.2l10-8.4" />
    </>
  ),
  ray: (
    <>
      <circle cx="5.5" cy="17" r="2" />
      <path d="M7.1 15.8L20.3 5.6M15.6 5.5h4.8v4.8" />
    </>
  ),
  hline: (
    <>
      <path d="M3 12h7M14 12h7" />
      <circle cx="12" cy="12" r="2" />
    </>
  ),
  vline: (
    <>
      <path d="M12 3v7M12 14v7" />
      <circle cx="12" cy="12" r="2" />
    </>
  ),
  rect: (
    <>
      <path d="M7.3 7H19v8.2M16.7 17H5V8.8" />
      <circle cx="5" cy="7" r="1.8" />
      <circle cx="19" cy="17" r="1.8" />
    </>
  ),
  fib: <path d="M4 5h16M4 9.5h16M4 13h16M4 19h16M6.5 19L17.5 5" />,
  magnet: <path d="M6 4.5v8a6 6 0 0012 0v-8h-4v8a2 2 0 01-4 0v-8zM6 8.5h4M14 8.5h4" />,
  'chart-candles': (
    <>
      <path d="M6.5 4v3M6.5 15v4M12 7v3M12 17v3M17.5 3.5V6M17.5 12v4" />
      <rect x="4.7" y="7" width="3.6" height="8" rx="0.6" {...FILL} />
      <rect x="10.2" y="10" width="3.6" height="7" rx="0.6" {...FILL} />
      <rect x="15.7" y="6" width="3.6" height="6" rx="0.6" {...FILL} />
    </>
  ),
  'chart-hollow': (
    <>
      <path d="M6.5 4v3M6.5 15v4M12 7v3M12 17v3M17.5 3.5V6M17.5 12v4" />
      <rect x="4.7" y="7" width="3.6" height="8" rx="0.6" />
      <rect x="10.2" y="10" width="3.6" height="7" rx="0.6" />
      <rect x="15.7" y="6" width="3.6" height="6" rx="0.6" />
    </>
  ),
  'chart-bars': <path d="M6.5 5v13M4 15h2.5M6.5 8H9M12 8v12M9.5 17H12M12 11h2.5M17.5 4v12M15 13h2.5M17.5 7H20" />,
  'chart-line': <path d="M3.5 16.5l5-5.5 4 3.5L20 6" />,
  'chart-area': (
    <>
      <path d="M3.5 15l5-5 4 3L20 5.5v14H3.5z" fill="currentColor" fillOpacity="0.18" stroke="none" />
      <path d="M3.5 15l5-5 4 3L20 5.5M3.5 19.5H20" />
    </>
  ),
  indicator: (
    <>
      <path d="M3 12h18" strokeDasharray="1.5 3.2" />
      <path d="M3 15c2.5 0 3-8 6-8s3.5 10 6.5 10 3-7 5.5-7" />
    </>
  ),
  list: <path d="M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01" />,
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 7.8h.01" />
    </>
  ),
  trade: <path d="M4 8.5h14M14.5 5L18 8.5 14.5 12M20 15.5H6M9.5 12L6 15.5 9.5 19" />,
  chart: <path d="M4 4v16h16M7.5 15l3.5-4 3 2.5 5-6" />,
  grip: <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" strokeWidth="2.4" />,
  'arrow-up': <path d="M12 19V5M6 11l6-6 6 6" />,
  'arrow-down': <path d="M12 5v14M6 13l6 6 6-6" />,
  keyboard: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <path d="M6.5 10h.01M10.2 10h.01M13.8 10h.01M17.5 10h.01M6.5 14h.01M17.5 14h.01M9.8 14h4.4" />
    </>
  ),
  warning: <path d="M12 4l9 15.5H3zM12 10v4.5M12 17h.01" />,
  flask: <path d="M9.5 3.5h5M10.5 3.5v6L5 18.5a1.5 1.5 0 001.3 2.2h11.4a1.5 1.5 0 001.3-2.2L13.5 9.5v-6M7.6 15h8.8" />,
  refresh: <path d="M5 11a7 7 0 0112.5-3.5M17.7 3.7v4h-4M19 13a7 7 0 01-12.5 3.5M6.3 20.3v-4h4" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  'panel-right': (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M14.5 4.5v15" />
    </>
  ),
  'panel-bottom': (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M3.5 14.5h17" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  wallet: (
    <>
      <rect x="4" y="8" width="16" height="11.5" rx="2" />
      <path d="M4 10V7a2 2 0 012-2h10.5v3M16 13.8h.01" />
    </>
  ),
  bell: <path d="M6.5 16.5V11a5.5 5.5 0 0111 0v5.5l1.5 2H5zM10 20.5a2.2 2.2 0 004 0" />,
  external: <path d="M13.5 4.5h6v6M19.5 4.5L11 13M17.5 14v4A1.5 1.5 0 0116 19.5H6A1.5 1.5 0 014.5 18V8A1.5 1.5 0 016 6.5h4" />,
};
