/**
 * Plain-language descriptions of drawings for accessible object lists and screen-reader
 * announcements.
 */
import { hasPicture } from './images';
import { parsePostLink } from './post';
import { tableCells } from './table';
import type { Drawing, DrawingPoint, DrawingToolMeta } from './types';
import { DRAWING_TOOL_META, requiredPoints } from './types';

function firstLine(text: string | undefined): string {
  return (text ?? '').split('\n')[0].trim();
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

/**
 * One sentence describing a drawing, without a trailing full stop, e.g.
 *  - "Horizontal level at 231.40"
 *  - "Vertical line at Dec 3, 15:30"
 *  - "Horizontal ray at 231.40 from Dec 3, 15:30"
 *  - "Trend line from Dec 3, 15:30 at 228.10 to Dec 9, 17:00 at 236.75"
 *  - "Ray from Dec 3, 15:30 at 228.10 through Dec 9, 17:00 at 236.75"
 *  - "Rectangle from Dec 3, 15:30 to Dec 9, 17:00, between 228.10 and 236.75" (earlier time and
 *    lower price first, whatever the corner order)
 *  - "Fibonacci retracement from Dec 3, 15:30 at 228.10 to Dec 9, 17:00 at 236.75"
 *  - "Note "Earnings" at Dec 3, 15:30 at 228.10" (text tools: the first line of their text)
 *  - "Table with 4 rows and 2 columns at Dec 3, 15:30 at 228.10"
 *  - "Post by jack (@jack) at Dec 3, 15:30 at 228.10"
 * Locked drawings get ", locked" appended. A malformed drawing (too few points, unknown type)
 * degrades to its tool label, or "Drawing" when even the type is unknown.
 */
export function describeDrawing(
  drawing: Drawing,
  formatPrice: (price: number) => string,
  formatTime: (time: number) => string,
): string {
  const meta = DRAWING_TOOL_META[drawing.type] as DrawingToolMeta | undefined;
  const suffix = drawing.locked ? ', locked' : '';
  if (!meta) return `Drawing${suffix}`;
  const points: readonly DrawingPoint[] = Array.isArray(drawing.points) ? drawing.points : [];
  if (points.length < requiredPoints(drawing.type)) return `${meta.label}${suffix}`;
  const a = points[0];
  const at = (p: DrawingPoint): string => `${formatTime(p.time)} at ${formatPrice(p.price)}`;
  let body: string;
  switch (drawing.type) {
    case 'hline':
      body = `${meta.label} at ${formatPrice(a.price)}`;
      break;
    case 'vline':
      body = `${meta.label} at ${formatTime(a.time)}`;
      break;
    case 'hray':
      body = `${meta.label} at ${formatPrice(a.price)} from ${formatTime(a.time)}`;
      break;
    case 'ray':
      body = `${meta.label} from ${at(a)} through ${at(points[1])}`;
      break;
    case 'rect': {
      const b = points[1];
      const from = formatTime(Math.min(a.time, b.time));
      const to = formatTime(Math.max(a.time, b.time));
      const low = formatPrice(Math.min(a.price, b.price));
      const high = formatPrice(Math.max(a.price, b.price));
      body = `${meta.label} from ${from} to ${to}, between ${low} and ${high}`;
      break;
    }
    case 'trendline':
    case 'fib':
      body = `${meta.label} from ${at(a)} to ${at(points[1])}`;
      break;
    case 'table': {
      const cells = tableCells(drawing.text ?? meta.text ?? '');
      body = `${meta.label} with ${count(cells.length, 'row')} and ${count(cells[0].length, 'column')} at ${at(a)}`;
      break;
    }
    case 'post': {
      const link = parsePostLink(drawing.link);
      const author = firstLine(drawing.text) || (link ? `@${link.handle}` : '');
      body = author ? `${meta.label} by ${author} at ${at(a)}` : `${meta.label} without a link at ${at(a)}`;
      break;
    }
    case 'image':
      body = `${meta.label}${hasPicture(drawing.image) ? '' : ' without a picture'} at ${at(a)}`;
      break;
    default: {
      const last = points[points.length - 1];
      // Text tools read their first line; one without any text (a bare pin) is named by its tool alone.
      const text = meta.text !== undefined ? firstLine(drawing.text ?? meta.text) : '';
      if (text !== '') body = `${meta.label} "${text}" at ${at(a)}`;
      else if (points.length === 1) body = `${meta.label} at ${at(a)}`;
      else if (points.length === 2) body = `${meta.label} from ${at(a)} to ${at(last)}`;
      else body = `${meta.label} with ${points.length} points, from ${at(a)} to ${at(last)}`;
    }
  }
  return body + suffix;
}
