import type { CSSProperties } from 'react';
import type { LineStyle } from '../../chart/drawings/types';
import { LINE_STYLES, MAX_LINE_WIDTH, MIN_LINE_WIDTH } from '../../store';
import type { SegmentOption } from '../../ui';

export const LINE_STYLE_LABELS: Record<LineStyle, string> = { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' };

/** Line widths, 1 to 4 px, as segments that show a sample stroke. */
export const WIDTH_OPTIONS: SegmentOption[] = Array.from({ length: MAX_LINE_WIDTH - MIN_LINE_WIDTH + 1 }, (_, index) => {
  const width = MIN_LINE_WIDTH + index;
  return {
    value: String(width),
    ariaLabel: `${width} ${width === 1 ? 'pixel' : 'pixels'}`,
    label: <span className="k-inspector__stroke" style={{ '--k-stroke': `${width}px` } as CSSProperties} aria-hidden="true" />,
  };
});

/** Line styles as segments that show a sample stroke. */
export const STYLE_OPTIONS: SegmentOption<LineStyle>[] = LINE_STYLES.map((style) => ({
  value: style,
  ariaLabel: LINE_STYLE_LABELS[style],
  label: <span className="k-inspector__stroke" data-style={style} aria-hidden="true" />,
}));

/** The widths a width menu offers. */
export const LINE_WIDTHS: readonly number[] = Array.from({ length: MAX_LINE_WIDTH - MIN_LINE_WIDTH + 1 }, (_, index) => MIN_LINE_WIDTH + index);
