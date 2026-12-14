/**
 * Fixed mid-tone colours offered for indicators and drawings. They are stored in saved state, so
 * they are literal hex values (canvas cannot resolve CSS variables) chosen to stay legible on both
 * the dark and the light chart background.
 */
export const SERIES_COLORS: readonly string[] = [
  '#4f8ff7', // blue
  '#e08a1e', // amber
  '#a66bd9', // violet
  '#1fa99b', // teal
  '#e0669b', // pink
  '#8aa82e', // olive
  '#e5645a', // coral
  '#8b93a1', // slate
];

export const SERIES_COLOR_NAMES: Record<string, string> = {
  '#4f8ff7': 'Blue',
  '#e08a1e': 'Amber',
  '#a66bd9': 'Violet',
  '#1fa99b': 'Teal',
  '#e0669b': 'Pink',
  '#8aa82e': 'Olive',
  '#e5645a': 'Coral',
  '#8b93a1': 'Slate',
};

export const DEFAULT_DRAWING_COLOR = SERIES_COLORS[0];
