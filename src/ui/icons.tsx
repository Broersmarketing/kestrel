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
  'cursor-cross',
  'cursor-horizontal',
  'cursor-vertical',
  'cursor-dot',
  'eraser',
  'trendline',
  'ray',
  'hline',
  'hray',
  'vline',
  'rect',
  'fib',
  'tool-infoLine',
  'tool-extendedLine',
  'tool-trendAngle',
  'tool-parallelChannel',
  'tool-regressionTrend',
  'tool-flatTopBottom',
  'tool-disjointChannel',
  'tool-pitchfork',
  'tool-schiffPitchfork',
  'tool-modifiedSchiffPitchfork',
  'tool-insidePitchfork',
  'tool-fibExtension',
  'tool-fibChannel',
  'tool-fibTimeZone',
  'tool-fibFan',
  'tool-fibTimeExtension',
  'tool-fibCircles',
  'tool-fibSpiral',
  'tool-fibArcs',
  'tool-fibWedge',
  'tool-pitchfan',
  'tool-gannBox',
  'tool-gannSquare',
  'tool-gannFan',
  'tool-xabcd',
  'tool-cypher',
  'tool-headShoulders',
  'tool-abcd',
  'tool-trianglePattern',
  'tool-threeDrives',
  'tool-elliottImpulse',
  'tool-elliottCorrection',
  'tool-elliottTriangle',
  'tool-elliottDoubleCombo',
  'tool-elliottTripleCombo',
  'tool-cyclicLines',
  'tool-timeCycles',
  'tool-sineLine',
  'tool-longPosition',
  'tool-shortPosition',
  'tool-forecast',
  'tool-anchoredVwap',
  'tool-priceRange',
  'tool-dateRange',
  'tool-dateAndPriceRange',
  'tool-brush',
  'tool-highlighter',
  'tool-arrow',
  'tool-arrowMarkUp',
  'tool-arrowMarkDown',
  'tool-rotatedRect',
  'tool-path',
  'tool-polyline',
  'tool-circle',
  'tool-ellipse',
  'tool-triangle',
  'tool-arc',
  'tool-curve',
  'tool-doubleCurve',
  'tool-text',
  'tool-note',
  'tool-callout',
  'tool-comment',
  'tool-priceLabel',
  'tool-priceNote',
  'tool-signpost',
  'tool-flag',
  'tool-emoji',
  'tool-crossLine',
  'tool-gannSquareFixed',
  'tool-barsPattern',
  'tool-ghostFeed',
  'tool-sector',
  'tool-fixedRangeVolumeProfile',
  'tool-anchoredVolumeProfile',
  'tool-arrowMarker',
  'tool-pin',
  'tool-table',
  'tool-image',
  'tool-post',
  'tool-idea',
  'tool-measure',
  'tool-zoomArea',
  'pencil-lock',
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
  'compare',
  'replay',
  'play',
  'pause',
  'step-forward',
  'bolt',
  'gear',
  'fullscreen',
  'fullscreen-exit',
  'camera',
  'download',
  'user',
  'home',
  'arrow-right',
  'log-out',
  'templates',
  'pencil',
  'text-t',
  'hex-settings',
  'alarm-plus',
  'layers',
  'clone',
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
  'cursor-cross': <path d="M12 3v6M12 15v6M3 12h6M15 12h6" />,
  'cursor-horizontal': <path d="M3 12h6.5M14.5 12H21" />,
  'cursor-vertical': <path d="M12 3v6.5M12 14.5V21" />,
  'cursor-dot': <circle cx="12" cy="12" r="3" {...FILL} />,
  eraser: <path d="M9 20h11M4.4 14.6l9.2-9.2a2 2 0 012.8 0l3.2 3.2a2 2 0 010 2.8L11.6 19.4a2 2 0 01-1.4.6H8.4a2 2 0 01-1.4-.6l-2.6-2.6a2 2 0 010-2.8zM9 10l5 5" />,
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
  hray: (
    <>
      <circle cx="5" cy="12" r="2" />
      <path d="M7 12h14M17.5 8.5L21 12l-3.5 3.5" />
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
  fib: (
    <>
      <circle cx="4.5" cy="5" r="1.8" />
      <circle cx="19.5" cy="19" r="1.8" />
      <path d="M6.3 5H21M3 12h18M3 19h14.7" />
    </>
  ),
  'tool-infoLine': <><circle cx="5" cy="18" r="2" /><circle cx="19" cy="9" r="2" /><path d="M6.7 16.9l10.6-6.8" /><rect x="3" y="3.5" width="9" height="5.5" rx="1" /></>,
  'tool-extendedLine': <><circle cx="8.5" cy="15" r="2" /><circle cx="15.5" cy="9" r="2" /><path d="M3 19.7l4-3.4M10 13.7l4-3.4M17 7.7l4-3.4" /></>,
  'tool-trendAngle': <path d="M4 19h16M4 19L17 6M11 19a7 7 0 00-2-5" />,
  'tool-parallelChannel': <path d="M3 13L15 5M9 19l12-8M6 16l12-8" strokeDasharray="0" />,
  'tool-regressionTrend': <><path d="M3 16L21 8" /><path d="M3 11.5L21 3.5M3 20.5L21 12.5" strokeDasharray="2 2.5" /></>,
  'tool-flatTopBottom': <path d="M3 18l18-9M3 5.5h18" />,
  'tool-disjointChannel': <path d="M3 7.5l18 5M3 18.5l18-5" />,
  'tool-pitchfork': <><path d="M5 12h16M9 6h12M9 18h12M9 6v12" /><circle cx="3.5" cy="12" r="1.5" /></>,
  'tool-schiffPitchfork': <><path d="M7 12h14M10 6h11M10 18h11M10 6v12" /><path d="M3 17l4-5" strokeDasharray="2 2" /></>,
  'tool-modifiedSchiffPitchfork': <><path d="M8 12h13M11 6h10M11 18h10M11 6v12" /><path d="M3 19l5-7" strokeDasharray="2 2" /></>,
  'tool-insidePitchfork': <path d="M3 12h18M8 7.5h13M8 16.5h13M8 7.5v9" />,
  'tool-fibExtension': <path d="M4 5h16M4 9.5h16M4 14h16M5 20l4-9 4 5 4-5" />,
  'tool-fibChannel': <path d="M3 10L21 4M3 15L21 9M3 20l18-6" />,
  'tool-fibTimeZone': <path d="M4 4v16M6.5 4v16M9.5 4v16M13.5 4v16M19.5 4v16" />,
  'tool-fibFan': <path d="M4 20L20 4M4 20L20 9.5M4 20l16-5M4 20h16" />,
  'tool-fibTimeExtension': <path d="M8 4v16M12.5 4v16M19 4v16M3 15l2.5-5 2.5 3" />,
  'tool-fibCircles': <><circle cx="12" cy="12" r="3" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="9" /></>,
  'tool-fibSpiral': <path d="M12 12a2 2 0 012 2 4 4 0 01-4 4 6 6 0 01-6-6 8 8 0 018-8 9 9 0 019 9" />,
  'tool-fibArcs': <path d="M8 20a12 12 0 0112-12M12 20a8 8 0 018-8M16 20a4 4 0 014-4" />,
  'tool-fibWedge': <path d="M4 20L19 6M4 20h16M10.5 20a6.5 6.5 0 00-1.8-4.5M15.5 20a11.5 11.5 0 00-3.4-8.1" />,
  'tool-pitchfan': <path d="M4 12L20 4M4 12l16-3.5M4 12h16M4 12l16 3.5M4 12l16 8" />,
  'tool-gannBox': <><rect x="4" y="4" width="16" height="16" rx="1" /><path d="M10 4v16M14 4v16M4 10h16M4 14h16" /></>,
  'tool-gannSquare': <><rect x="4" y="4" width="16" height="16" rx="1" /><path d="M4 4l16 16M20 4L4 20M12 4v16M4 12h16" /></>,
  'tool-gannFan': <path d="M4 20L20 4M4 20L13 4M4 20l16-9M4 20L8 4M4 20l16-4" />,
  'tool-xabcd': <path d="M3 18l4-12 4 8 4-6 5 10M3 18l8-4" />,
  'tool-cypher': <path d="M3 16l4-11 5 7 3-5 6 12" />,
  'tool-headShoulders': <path d="M2 18l4-7 3 4 3-11 3 11 3-4 4 7M4 15.5h16" />,
  'tool-abcd': <path d="M4 6l5 12 5-7 6 9" />,
  'tool-trianglePattern': <path d="M3 5l6 14 5-10 4 6M3 5l18 9M9 19l12-5" />,
  'tool-threeDrives': <path d="M3 19l3.5-6 2 2 4-6.5 2 2 4-6.5 2.5 2" />,
  'tool-elliottImpulse': <path d="M3 19l4-7 3 3 5-10 2 3 4-5" />,
  'tool-elliottCorrection': <path d="M3 5l6 11 4-5 7 9" />,
  'tool-elliottTriangle': <path d="M3 5l4 14 4-10 3 7 3-5 4 3" />,
  'tool-elliottDoubleCombo': <path d="M3 5l5 9 5-4 7 10" />,
  'tool-elliottTripleCombo': <path d="M3 4l4 7 3-3 4 7 3-3 4 8" />,
  'tool-cyclicLines': <path d="M4.5 4v16M9.5 4v16M14.5 4v16M19.5 4v16" />,
  'tool-timeCycles': <path d="M2 18a5 5 0 0110 0M12 18a5 5 0 0110 0M2 18h20" />,
  'tool-sineLine': <path d="M2 12c2.5-7 5-7 7.5 0s5 7 7.5 0 3-4.5 5-4.5" />,
  'tool-longPosition': <><rect x="4" y="4" width="16" height="8" fill="currentColor" fillOpacity="0.3" stroke="none" /><path d="M4 4h16v16H4zM4 12h16" /></>,
  'tool-shortPosition': <><rect x="4" y="12" width="16" height="8" fill="currentColor" fillOpacity="0.3" stroke="none" /><path d="M4 4h16v16H4zM4 12h16" /></>,
  'tool-forecast': <path d="M4 17l5-5 4 3 7-8M15 7h5v5" />,
  'tool-anchoredVwap': <><path d="M6 4v16" /><path d="M6 14c4-1 7-6 14-7" /><circle cx="6" cy="14" r="1.8" /></>,
  'tool-priceRange': <path d="M4 5h16M4 19h16M12 8v10M9 11l3-3 3 3" />,
  'tool-dateRange': <path d="M5 4v16M19 4v16M6 12h10M13 9l3 3-3 3" />,
  'tool-dateAndPriceRange': <><rect x="4" y="4" width="16" height="16" rx="1" /><path d="M12 7v10M7 12h10" /></>,
  'tool-brush': <path d="M4 19c3-1 3-5 6-6 4-1 5 4 10-3" />,
  'tool-highlighter': <path d="M4 20h8M14 4l6 6-8 8H8v-4z" />,
  'tool-arrow': <path d="M5 19L19 5M11 5h8v8" />,
  'tool-arrowMarkUp': <path d="M12 4l6 7h-3.5v9h-5v-9H6z" />,
  'tool-arrowMarkDown': <path d="M12 20l6-7h-3.5V4h-5v9H6z" />,
  'tool-rotatedRect': <path d="M4 14l8-10 8 6-8 10z" />,
  'tool-path': <path d="M4 18l4-8 6 4 6-8M16 6h4v4" />,
  'tool-polyline': <path d="M3 18l5-9 5 6 4-9 4 5" />,
  'tool-circle': <circle cx="12" cy="12" r="8" />,
  'tool-ellipse': <ellipse cx="12" cy="12" rx="9" ry="6" />,
  'tool-triangle': <path d="M12 4l8 15H4z" />,
  'tool-arc': <path d="M4 17c3-9 13-9 16 0z" />,
  'tool-curve': <path d="M4 18c4-14 12-14 16 0" />,
  'tool-doubleCurve': <path d="M3 12c3-8 6-8 9 0s6 8 9 0" />,
  'tool-text': <path d="M5 5h14M12 5v14M9 19h6" />,
  'tool-note': <path d="M5 4h14v12h-5l-2 4-2-4H5zM8.5 8h7M8.5 11.5h5" />,
  'tool-callout': <path d="M4 4h16v10H10l-5 6v-6H4z" />,
  'tool-comment': <path d="M12 4c4.4 0 8 2.9 8 6.5S16.4 17 12 17l-5 3 1-4.2C5.6 14.6 4 12.7 4 10.5 4 6.9 7.6 4 12 4z" />,
  'tool-priceLabel': <path d="M3 12l5-6h13v12H8zM8.5 12h.01" />,
  'tool-priceNote': <path d="M4 19l6-6M10 6h10v8H10z" />,
  'tool-signpost': <path d="M12 21V9M6 3h12v6H6z" />,
  'tool-flag': <path d="M6 21V4h11l-2.5 4L17 12H6" />,
  'tool-emoji': <><circle cx="12" cy="12" r="8.5" /><path d="M8.5 14c1.8 2 5.2 2 7 0M9.2 9.5h.01M14.8 9.5h.01" /></>,
  'tool-crossLine': <><path d="M3 12h7M14 12h7M12 3v7M12 14v7" /><circle cx="12" cy="12" r="2" /></>,
  'tool-gannSquareFixed': <><rect x="4" y="4" width="16" height="16" rx="1" /><path d="M4 20L20 4M4 12a8 8 0 018 8M4 6a14 14 0 0114 14" /></>,
  'tool-barsPattern': <><path d="M6 4.5V8M6 15v4M12 3v3.5M12 13.5V17M18 7v3.5M18 17.5V21" /><rect x="4.4" y="8" width="3.2" height="7" rx="0.6" /><rect x="10.4" y="6.5" width="3.2" height="7" rx="0.6" /><rect x="16.4" y="10.5" width="3.2" height="7" rx="0.6" /></>,
  'tool-ghostFeed': <><path d="M3.5 18.5L20.5 6" strokeDasharray="1.5 3" /><path d="M9 8v2.5M9 16v2.5M15 4.5V7M15 12.5V15" /><rect x="7.4" y="10.5" width="3.2" height="5.5" rx="0.6" strokeDasharray="2 1.6" /><rect x="13.4" y="7" width="3.2" height="5.5" rx="0.6" strokeDasharray="2 1.6" /></>,
  'tool-sector': <><path d="M5 19V6a13 13 0 0113 13z" /><path d="M5 12.5a6.5 6.5 0 016.5 6.5" /></>,
  'tool-fixedRangeVolumeProfile': <><path d="M4.5 4v16M19.5 4v16" /><path d="M7 7.5h5M7 12h9M7 16.5h6.5" strokeWidth="2.6" /></>,
  'tool-anchoredVolumeProfile': <><path d="M5 3.5V10M5 14v6.5" /><circle cx="5" cy="12" r="2" /><path d="M9.5 7.5h5M9.5 12h10M9.5 16.5h7" strokeWidth="2.6" /></>,
  'tool-arrowMarker': <path d="M19 5h-8.5l3 3L5 16.5 7.5 19l8.5-8.5 3 3z" />,
  'tool-pin': <><path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0113 0c0 4.8-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></>,
  'tool-table': <><rect x="3.5" y="5" width="17" height="14" rx="1.5" /><path d="M3.5 9.7h17M3.5 14.3h17M10 5v14" /></>,
  'tool-image': <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M3.5 16l4.5-4.5 3.5 3.5 3-3 6 5.5M15.5 9.2h.01" /></>,
  'tool-post': <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M7 8.2l3.4 3.4M10.4 8.2L7 11.6M13.5 10h4M7 15.3h10.5" /></>,
  'tool-idea': <path d="M9.5 17.5h5M10.5 20.5h3M8.5 14.5a6 6 0 117 0c-.6.5-1 1.2-1 2v1h-5v-1c0-.8-.4-1.5-1-2z" />,
  'tool-measure': <path d="M4 15.5L15.5 4 20 8.5 8.5 20zM7.5 13l1.8 1.8M10.5 10l1.8 1.8M13.5 7l1.8 1.8" />,
  'tool-zoomArea': <><path d="M4 4h3M10.5 4h3M4 4v3M4 10.5v3" /><circle cx="13.5" cy="13.5" r="4.7" /><path d="M17 17l3.5 3.5M13.5 11.5v4M11.5 13.5h4" /></>,
  'pencil-lock': <><path d="M4 20v-3.5L13.5 7l3.5 3.5L7.5 20zM11.5 9l3.5 3.5" /><rect x="14.5" y="15.5" width="6.5" height="5" rx="1" /><path d="M16.2 15.5v-1.1a1.55 1.55 0 013.1 0v1.1" /></>,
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
  templates: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
      <path d="M16.75 13.5v6.5M13.5 16.75H20" />
    </>
  ),
  pencil: <path d="M4.5 19.5l1.2-4.2L15.8 5.2a2.1 2.1 0 013 3L8.7 18.3zM13.5 7.5l3 3" />,
  'text-t': <path d="M6 5.5h12M12 5.5V19M9.5 19h5" />,
  'hex-settings': (
    <>
      <path d="M8 4h8l4.5 8-4.5 8H8L3.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  'alarm-plus': (
    <>
      <circle cx="11" cy="13" r="7" />
      <path d="M11 9.5V13l2.4 1.6M4 5.2l3-2.2M18 5.2L15 3M19 15.5v5M16.5 18H21.5" />
    </>
  ),
  layers: (
    <>
      <path d="M12 4l8.5 4.5L12 13 3.5 8.5z" />
      <path d="M3.5 12.5L12 17l8.5-4.5M3.5 16L12 20.5 20.5 16" />
    </>
  ),
  clone: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M15 9V6.5A1.5 1.5 0 0013.5 5h-7A1.5 1.5 0 005 6.5v7A1.5 1.5 0 006.5 15H9" />
    </>
  ),
  external: <path d="M13.5 4.5h6v6M19.5 4.5L11 13M17.5 14v4A1.5 1.5 0 0116 19.5H6A1.5 1.5 0 014.5 18V8A1.5 1.5 0 016 6.5h4" />,
  compare: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  replay: <path d="M11 7l-6 5 6 5zM19 7l-6 5 6 5z" />,
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  pause: <path d="M8.5 5.5v13M15.5 5.5v13" />,
  'step-forward': <path d="M6 5.5v13l9-6.5zM18 5.5v13" />,
  bolt: <path d="M13 3.5L5.5 13.5H12l-1 7 7.5-10H12z" />,
  gear: (
    <>
      <path d="M12 3.5l7.4 4.25v8.5L12 20.5l-7.4-4.25v-8.5z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  fullscreen: <path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15" />,
  'fullscreen-exit': <path d="M9 4.5V9H4.5M19.5 9H15V4.5M15 19.5V15h4.5M4.5 15H9v4.5" />,
  camera: (
    <>
      <path d="M4 8.5A1.5 1.5 0 015.5 7h2.3L9.3 5h5.4l1.5 2h2.3A1.5 1.5 0 0120 8.5v9a1.5 1.5 0 01-1.5 1.5h-13A1.5 1.5 0 014 17.5z" />
      <circle cx="12" cy="12.8" r="3.3" />
    </>
  ),
  download: <path d="M12 4.5v10.5M7.5 10.5L12 15l4.5-4.5M5 19.5h14" />,
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 19.5c.7-3.4 3.5-5.5 7-5.5s6.3 2.1 7 5.5" />
    </>
  ),
  home: <path d="M4.5 11L12 4.5l7.5 6.5M6.5 9.5v9.5h4v-5.5h3V19h4V9.5" />,
  'arrow-right': <path d="M4.5 12h14.5M13.5 6.5L19 12l-5.5 5.5" />,
  'log-out': <path d="M14 5H6.5A1.5 1.5 0 005 6.5v11A1.5 1.5 0 006.5 19H14M10.5 12h9M16 8l4 4-4 4" />,
};
