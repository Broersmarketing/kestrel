/**
 * Plain-language descriptions of drawings for accessible object lists and screen-reader
 * announcements.
 */
import type { Drawing, DrawingPoint, DrawingToolMeta } from './types';
import { DRAWING_TOOL_META } from './types';

/**
 * One sentence describing a drawing, without a trailing full stop, e.g.
 *  - "Horizontal level at 231.40"
 *  - "Vertical line at Dec 3, 15:30"
 *  - "Trend line from Dec 3, 15:30 at 228.10 to Dec 9, 17:00 at 236.75"
 *  - "Ray from Dec 3, 15:30 at 228.10 through Dec 9, 17:00 at 236.75"
 *  - "Rectangle from Dec 3, 15:30 to Dec 9, 17:00, between 228.10 and 236.75" (earlier time and
 *    lower price first, whatever the corner order)
 *  - "Fibonacci retracement from Dec 3, 15:30 at 228.10 to Dec 9, 17:00 at 236.75"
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
  if (points.length < meta.points) return `${meta.label}${suffix}`;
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
    default:
      body = `${meta.label} from ${at(a)} to ${at(points[1])}`;
  }
  return body + suffix;
}
