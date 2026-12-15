/**
 * The prices a drawing marks, by name: what an alert on it can be set at, and the prices its
 * settings let you type in.
 */
import { fibLevels } from '../../../chart/drawings/geometry';
import { fibLabel } from '../../../chart/drawings/render';
import type { Drawing, DrawingType } from '../../../chart/drawings/types';
import { DRAWING_TOOL_META, isLevelType } from '../../../chart/drawings/types';

/** One named price of a drawing. */
export interface DrawingPrice {
  /** What the price is: "Price", "Point 2", "Entry", "50.00%"… */
  label: string;
  price: number;
}

/** Tools that mark times, not prices: the prices of their points only say where they were clicked. */
const TIME_TOOLS: ReadonlySet<DrawingType> = new Set<DrawingType>(['vline', 'fibTimeZone', 'fibTimeExtension', 'cyclicLines', 'timeCycles', 'dateRange']);

/** Tools that put content on the chart (a picture, a table, a post, an idea, an emoji), not a price. */
const CONTENT_TOOLS: ReadonlySet<DrawingType> = new Set<DrawingType>(['image', 'table', 'post', 'idea', 'emoji']);

/** What each point of a drawing is called. */
function pointLabels(drawing: Drawing): string[] {
  if (drawing.type === 'longPosition' || drawing.type === 'shortPosition') return ['Entry', 'Target', 'Stop'];
  if (drawing.points.length === 1) return ['Price'];
  return drawing.points.map((_, index) => `Point ${index + 1}`);
}

/**
 * The prices of a drawing's points that can be typed in, in point order: every point of a drawing
 * with a set number of points. None for a tool that marks times, or one of any number of points
 * (a path, a brush stroke).
 */
export function pointPrices(drawing: Drawing): DrawingPrice[] {
  const meta = DRAWING_TOOL_META[drawing.type];
  if (TIME_TOOLS.has(drawing.type) || meta.open === true || meta.freehand === true) return [];
  const labels = pointLabels(drawing);
  return drawing.points.map((point, index) => ({ label: labels[index], price: point.price }));
}

/**
 * The prices an alert on a drawing can be set at: a level's price, a Fib retracement's levels
 * (highest first, named as on the chart), a position's entry, target and stop, the highest and
 * lowest point of a brush stroke, or each point of any other drawing. None for a tool that marks
 * times or one that holds content.
 */
export function alertPrices(drawing: Drawing): DrawingPrice[] {
  const meta = DRAWING_TOOL_META[drawing.type];
  if (TIME_TOOLS.has(drawing.type) || CONTENT_TOOLS.has(drawing.type)) return [];
  if (isLevelType(drawing.type)) return [{ label: 'Price', price: drawing.points[0].price }];
  if (drawing.type === 'fib') {
    return fibLevels(drawing.points[0].price, drawing.points[1].price)
      .map(({ ratio, price }) => ({ label: fibLabel(ratio), price }))
      .sort((a, b) => b.price - a.price);
  }
  if (meta.freehand === true) {
    const prices = drawing.points.map((point) => point.price);
    return [
      { label: 'Highest point', price: Math.max(...prices) },
      { label: 'Lowest point', price: Math.min(...prices) },
    ];
  }
  const labels = pointLabels(drawing);
  return drawing.points.map((point, index) => ({ label: labels[index], price: point.price }));
}
