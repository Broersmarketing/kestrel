/**
 * Drawing-tool contracts shared by the drawing layer (src/chart/drawings), the chart engine
 * (src/chart), the stores and the UI.
 *
 * Drawings are anchored in DATA space (time + price), never pixels, so they survive zooming,
 * panning, resizing and switching interval.
 */

/** Every drawing tool. The order is the order of the tool menus. */
export type DrawingType =
  | 'trendline'
  | 'ray'
  | 'infoLine'
  | 'extendedLine'
  | 'trendAngle'
  | 'hline'
  | 'hray'
  | 'vline'
  | 'crossLine'
  | 'parallelChannel'
  | 'regressionTrend'
  | 'flatTopBottom'
  | 'disjointChannel'
  | 'pitchfork'
  | 'schiffPitchfork'
  | 'modifiedSchiffPitchfork'
  | 'insidePitchfork'
  | 'fib'
  | 'fibExtension'
  | 'fibChannel'
  | 'fibTimeZone'
  | 'fibFan'
  | 'fibTimeExtension'
  | 'fibCircles'
  | 'fibSpiral'
  | 'fibArcs'
  | 'fibWedge'
  | 'pitchfan'
  | 'gannBox'
  | 'gannSquareFixed'
  | 'gannSquare'
  | 'gannFan'
  | 'xabcd'
  | 'cypher'
  | 'headShoulders'
  | 'abcd'
  | 'trianglePattern'
  | 'threeDrives'
  | 'elliottImpulse'
  | 'elliottCorrection'
  | 'elliottTriangle'
  | 'elliottDoubleCombo'
  | 'elliottTripleCombo'
  | 'cyclicLines'
  | 'timeCycles'
  | 'sineLine'
  | 'longPosition'
  | 'shortPosition'
  | 'forecast'
  | 'barsPattern'
  | 'ghostFeed'
  | 'sector'
  | 'anchoredVwap'
  | 'fixedRangeVolumeProfile'
  | 'anchoredVolumeProfile'
  | 'priceRange'
  | 'dateRange'
  | 'dateAndPriceRange'
  | 'brush'
  | 'highlighter'
  | 'arrowMarker'
  | 'arrow'
  | 'arrowMarkUp'
  | 'arrowMarkDown'
  | 'rect'
  | 'rotatedRect'
  | 'path'
  | 'circle'
  | 'ellipse'
  | 'polyline'
  | 'triangle'
  | 'arc'
  | 'curve'
  | 'doubleCurve'
  | 'text'
  | 'note'
  | 'priceNote'
  | 'pin'
  | 'table'
  | 'callout'
  | 'comment'
  | 'priceLabel'
  | 'signpost'
  | 'flag'
  | 'image'
  | 'post'
  | 'idea'
  | 'emoji'
  | 'measure'
  | 'zoomArea';

/** 'cursor' means no drawing tool is armed: pointer input pans/zooms/selects. */
export type DrawingTool = 'cursor' | DrawingType;

/** Tool menus of the drawing rail, in rail order. */
export type DrawingToolGroup = 'lines' | 'fib' | 'patterns' | 'forecast' | 'shapes' | 'text';

export const DRAWING_TOOL_GROUPS: readonly DrawingToolGroup[] = ['lines', 'fib', 'patterns', 'forecast', 'shapes', 'text'];

export const DRAWING_TOOL_GROUP_LABELS: Record<DrawingToolGroup, string> = {
  lines: 'Lines, channels and pitchforks',
  fib: 'Fibonacci and Gann',
  patterns: 'Patterns and cycles',
  forecast: 'Forecasting and measuring',
  shapes: 'Shapes and brushes',
  text: 'Text and notes',
};

export interface DrawingToolMeta {
  type: DrawingType;
  /** The rail menu the tool is in. View tools (`transient`) are in none: they have their own rail buttons. */
  group?: DrawingToolGroup;
  /** Heading the tool is listed under inside its group's menu. */
  section?: string;
  /** Menu / tooltip label. */
  label: string;
  /** One-line hint shown while the tool is armed. */
  hint: string;
  /**
   * How many anchor points the user places. For `open` and `freehand` tools this is the minimum.
   */
  points: number;
  /**
   * How many points the stored drawing has when it differs from `points`: the rest are filled in
   * when it is created (a position's target and stop) and can then be dragged.
   */
  stored?: number;
  /** Any number of points: finish by clicking the last point again or pressing Escape. */
  open?: boolean;
  /** Drawn by pressing and dragging; every pointer move adds a point. */
  freehand?: boolean;
  /** Text tools: the text a new drawing starts with. */
  text?: string;
  /**
   * A view tool: nothing is stored. The measurement stays on screen until the next click; the
   * zoom area becomes the visible time range.
   */
  transient?: boolean;
}

/** Most points kept for an `open` tool. */
export const MAX_OPEN_POINTS = 100;
/** Most points kept for a `freehand` tool. */
export const MAX_FREEHAND_POINTS = 2000;

/** Text a new table starts with: a small trade plan. Rows are lines, cells are separated by tabs. */
export const DEFAULT_TABLE_TEXT = 'Level\tPrice\nEntry\t\nStop\t\nTarget\t';

export const DRAWING_TOOL_META: Record<DrawingType, DrawingToolMeta> = {
  trendline: { type: 'trendline', group: 'lines', section: 'Lines', label: 'Trend line', hint: 'Pick two points to connect.', points: 2 },
  ray: { type: 'ray', group: 'lines', section: 'Lines', label: 'Ray', hint: 'Pick a start point, then a direction. The line extends to the right.', points: 2 },
  infoLine: { type: 'infoLine', group: 'lines', section: 'Lines', label: 'Info line', hint: 'Pick two points. The label shows the price change, bars and angle.', points: 2 },
  extendedLine: { type: 'extendedLine', group: 'lines', section: 'Lines', label: 'Extended line', hint: 'Pick two points. The line extends both ways.', points: 2 },
  trendAngle: { type: 'trendAngle', group: 'lines', section: 'Lines', label: 'Trend angle', hint: 'Pick two points. The label shows the angle of the line.', points: 2 },
  hline: { type: 'hline', group: 'lines', section: 'Lines', label: 'Horizontal level', hint: 'Pick a price for a support or resistance level.', points: 1 },
  hray: { type: 'hray', group: 'lines', section: 'Lines', label: 'Horizontal ray', hint: 'Pick a start point. The level extends to the right.', points: 1 },
  vline: { type: 'vline', group: 'lines', section: 'Lines', label: 'Vertical line', hint: 'Pick a time to mark.', points: 1 },
  crossLine: { type: 'crossLine', group: 'lines', section: 'Lines', label: 'Cross line', hint: 'Pick a point. A horizontal and a vertical line cross there.', points: 1 },
  parallelChannel: { type: 'parallelChannel', group: 'lines', section: 'Channels', label: 'Parallel channel', hint: 'Pick two points for the first line, then a third for the channel width.', points: 3 },
  regressionTrend: { type: 'regressionTrend', group: 'lines', section: 'Channels', label: 'Regression trend', hint: 'Pick the first and last bar. Shows the regression line and a two standard deviation channel.', points: 2 },
  flatTopBottom: { type: 'flatTopBottom', group: 'lines', section: 'Channels', label: 'Flat top/bottom', hint: 'Pick two points for the sloped line, then a third for the flat level.', points: 3 },
  disjointChannel: { type: 'disjointChannel', group: 'lines', section: 'Channels', label: 'Disjoint channel', hint: 'Pick two points for the first line, then where the mirrored second line starts.', points: 3 },
  pitchfork: { type: 'pitchfork', group: 'lines', section: 'Pitchforks', label: 'Pitchfork', hint: 'Pick the pivot, then the high and low of the swing.', points: 3 },
  schiffPitchfork: { type: 'schiffPitchfork', group: 'lines', section: 'Pitchforks', label: 'Schiff pitchfork', hint: 'Pick the pivot, then the high and low of the swing.', points: 3 },
  modifiedSchiffPitchfork: { type: 'modifiedSchiffPitchfork', group: 'lines', section: 'Pitchforks', label: 'Modified Schiff pitchfork', hint: 'Pick the pivot, then the high and low of the swing.', points: 3 },
  insidePitchfork: { type: 'insidePitchfork', group: 'lines', section: 'Pitchforks', label: 'Inside pitchfork', hint: 'Pick the pivot, then the high and low of the swing.', points: 3 },
  fib: { type: 'fib', group: 'fib', section: 'Fibonacci', label: 'Fib retracement', hint: 'Pick the start and end of a move.', points: 2 },
  fibExtension: { type: 'fibExtension', group: 'fib', section: 'Fibonacci', label: 'Trend-based Fib extension', hint: 'Pick the start and end of a move, then the end of the pullback.', points: 3 },
  fibChannel: { type: 'fibChannel', group: 'fib', section: 'Fibonacci', label: 'Fib channel', hint: 'Pick two points for the base line, then a third for the channel width.', points: 3 },
  fibTimeZone: { type: 'fibTimeZone', group: 'fib', section: 'Fibonacci', label: 'Fib time zone', hint: 'Pick two points one time unit apart.', points: 2 },
  fibFan: { type: 'fibFan', group: 'fib', section: 'Fibonacci', label: 'Fib speed resistance fan', hint: 'Pick the start and end of a move.', points: 2 },
  fibTimeExtension: { type: 'fibTimeExtension', group: 'fib', section: 'Fibonacci', label: 'Trend-based Fib time', hint: 'Pick the start and end of a move, then the end of the pullback.', points: 3 },
  fibCircles: { type: 'fibCircles', group: 'fib', section: 'Fibonacci', label: 'Fib circles', hint: 'Pick two points across the base circle.', points: 2 },
  fibSpiral: { type: 'fibSpiral', group: 'fib', section: 'Fibonacci', label: 'Fib spiral', hint: 'Pick the centre, then the start of the spiral.', points: 2 },
  fibArcs: { type: 'fibArcs', group: 'fib', section: 'Fibonacci', label: 'Fib speed resistance arcs', hint: 'Pick the start and end of a move.', points: 2 },
  fibWedge: { type: 'fibWedge', group: 'fib', section: 'Fibonacci', label: 'Fib wedge', hint: 'Pick the apex, then the two edges of the wedge.', points: 3 },
  pitchfan: { type: 'pitchfan', group: 'fib', section: 'Fibonacci', label: 'Pitchfan', hint: 'Pick the pivot, then the high and low of the swing.', points: 3 },
  gannBox: { type: 'gannBox', group: 'fib', section: 'Gann', label: 'Gann box', hint: 'Pick two opposite corners.', points: 2 },
  gannSquareFixed: { type: 'gannSquareFixed', group: 'fib', section: 'Gann', label: 'Gann square fixed', hint: 'Pick a corner, then how wide the square is. It stays square on screen.', points: 2 },
  gannSquare: { type: 'gannSquare', group: 'fib', section: 'Gann', label: 'Gann square', hint: 'Pick two opposite corners.', points: 2 },
  gannFan: { type: 'gannFan', group: 'fib', section: 'Gann', label: 'Gann fan', hint: 'Pick the pivot, then the 1x1 point.', points: 2 },
  xabcd: { type: 'xabcd', group: 'patterns', section: 'Chart patterns', label: 'XABCD pattern', hint: 'Pick the points X, A, B, C and D.', points: 5 },
  cypher: { type: 'cypher', group: 'patterns', section: 'Chart patterns', label: 'Cypher pattern', hint: 'Pick the points X, A, B, C and D.', points: 5 },
  headShoulders: { type: 'headShoulders', group: 'patterns', section: 'Chart patterns', label: 'Head and shoulders', hint: 'Pick seven points: start, left shoulder, neckline, head, neckline, right shoulder, end.', points: 7 },
  abcd: { type: 'abcd', group: 'patterns', section: 'Chart patterns', label: 'ABCD pattern', hint: 'Pick the points A, B, C and D.', points: 4 },
  trianglePattern: { type: 'trianglePattern', group: 'patterns', section: 'Chart patterns', label: 'Triangle pattern', hint: 'Pick four alternating highs and lows.', points: 4 },
  threeDrives: { type: 'threeDrives', group: 'patterns', section: 'Chart patterns', label: 'Three drives pattern', hint: 'Pick the start, then the end of each drive and pullback: six points.', points: 6 },
  elliottImpulse: { type: 'elliottImpulse', group: 'patterns', section: 'Elliott waves', label: 'Elliott impulse wave (12345)', hint: 'Pick the start, then the ends of waves 1 to 5.', points: 6 },
  elliottCorrection: { type: 'elliottCorrection', group: 'patterns', section: 'Elliott waves', label: 'Elliott correction wave (ABC)', hint: 'Pick the start, then the ends of waves A, B and C.', points: 4 },
  elliottTriangle: { type: 'elliottTriangle', group: 'patterns', section: 'Elliott waves', label: 'Elliott triangle wave (ABCDE)', hint: 'Pick the start, then the ends of waves A to E.', points: 6 },
  elliottDoubleCombo: { type: 'elliottDoubleCombo', group: 'patterns', section: 'Elliott waves', label: 'Elliott double combo wave (WXY)', hint: 'Pick the start, then the ends of waves W, X and Y.', points: 4 },
  elliottTripleCombo: { type: 'elliottTripleCombo', group: 'patterns', section: 'Elliott waves', label: 'Elliott triple combo wave (WXYXZ)', hint: 'Pick the start, then the ends of waves W, X, Y, X and Z.', points: 6 },
  cyclicLines: { type: 'cyclicLines', group: 'patterns', section: 'Cycles', label: 'Cyclic lines', hint: 'Pick two points one cycle apart.', points: 2 },
  timeCycles: { type: 'timeCycles', group: 'patterns', section: 'Cycles', label: 'Time cycles', hint: 'Pick the start and end of one cycle.', points: 2 },
  sineLine: { type: 'sineLine', group: 'patterns', section: 'Cycles', label: 'Sine line', hint: 'Pick a peak, then the next trough.', points: 2 },
  longPosition: { type: 'longPosition', group: 'forecast', section: 'Forecasting', label: 'Long position', hint: 'Pick the entry. Drag the target and stop to adjust.', points: 1, stored: 3 },
  shortPosition: { type: 'shortPosition', group: 'forecast', section: 'Forecasting', label: 'Short position', hint: 'Pick the entry. Drag the target and stop to adjust.', points: 1, stored: 3 },
  forecast: { type: 'forecast', group: 'forecast', section: 'Forecasting', label: 'Forecast', hint: 'Pick the start, then where you expect the price to go.', points: 2 },
  barsPattern: { type: 'barsPattern', group: 'forecast', section: 'Forecasting', label: 'Bars pattern', hint: 'Pick the first and last bar to copy (up to 200 bars). Then drag the copy anywhere; its handles stretch and flip it.', points: 2 },
  ghostFeed: { type: 'ghostFeed', group: 'forecast', section: 'Forecasting', label: 'Ghost feed', hint: 'Pick the turning points of a path you imagine. Sketch bars follow it. Click the last point again or press Escape to finish.', points: 2, open: true },
  sector: { type: 'sector', group: 'forecast', section: 'Forecasting', label: 'Sector', hint: 'Pick the centre, then where the arc starts and where it ends.', points: 3 },
  anchoredVwap: { type: 'anchoredVwap', group: 'forecast', section: 'Volume-based', label: 'Anchored VWAP', hint: 'Pick the bar to anchor the volume-weighted average price to.', points: 1 },
  fixedRangeVolumeProfile: { type: 'fixedRangeVolumeProfile', group: 'forecast', section: 'Volume-based', label: 'Fixed range volume profile', hint: 'Pick the first and last bar. Shows how much volume traded at each price in between.', points: 2 },
  anchoredVolumeProfile: { type: 'anchoredVolumeProfile', group: 'forecast', section: 'Volume-based', label: 'Anchored volume profile', hint: 'Pick the first bar. Shows how much volume traded at each price from there to the latest bar.', points: 1 },
  priceRange: { type: 'priceRange', group: 'forecast', section: 'Measurers', label: 'Price range', hint: 'Pick two prices to measure.', points: 2 },
  dateRange: { type: 'dateRange', group: 'forecast', section: 'Measurers', label: 'Date range', hint: 'Pick two times to measure.', points: 2 },
  dateAndPriceRange: { type: 'dateAndPriceRange', group: 'forecast', section: 'Measurers', label: 'Date and price range', hint: 'Pick two opposite corners to measure.', points: 2 },
  brush: { type: 'brush', group: 'shapes', section: 'Brushes', label: 'Brush', hint: 'Press and drag to draw.', points: 1, freehand: true },
  highlighter: { type: 'highlighter', group: 'shapes', section: 'Brushes', label: 'Highlighter', hint: 'Press and drag to highlight.', points: 1, freehand: true },
  arrowMarker: { type: 'arrowMarker', group: 'shapes', section: 'Arrows', label: 'Arrow marker', hint: 'Pick the tail and the tip of the arrow.', points: 2 },
  arrow: { type: 'arrow', group: 'shapes', section: 'Arrows', label: 'Arrow', hint: 'Pick the start and the tip of the arrow.', points: 2 },
  arrowMarkUp: { type: 'arrowMarkUp', group: 'shapes', section: 'Arrows', label: 'Arrow mark up', hint: 'Pick where the arrow points to.', points: 1 },
  arrowMarkDown: { type: 'arrowMarkDown', group: 'shapes', section: 'Arrows', label: 'Arrow mark down', hint: 'Pick where the arrow points to.', points: 1 },
  rect: { type: 'rect', group: 'shapes', section: 'Shapes', label: 'Rectangle', hint: 'Pick two opposite corners of a price zone.', points: 2 },
  rotatedRect: { type: 'rotatedRect', group: 'shapes', section: 'Shapes', label: 'Rotated rectangle', hint: 'Pick two points for one side, then a third for the width.', points: 3 },
  path: { type: 'path', group: 'shapes', section: 'Shapes', label: 'Path', hint: 'Pick points along the path. Click the last point again or press Escape to finish.', points: 2, open: true },
  circle: { type: 'circle', group: 'shapes', section: 'Shapes', label: 'Circle', hint: 'Pick the centre, then a point on the edge.', points: 2 },
  ellipse: { type: 'ellipse', group: 'shapes', section: 'Shapes', label: 'Ellipse', hint: 'Pick two opposite corners of the ellipse.', points: 2 },
  polyline: { type: 'polyline', group: 'shapes', section: 'Shapes', label: 'Polyline', hint: 'Pick points along the line. Click the last point again or press Escape to finish.', points: 2, open: true },
  triangle: { type: 'triangle', group: 'shapes', section: 'Shapes', label: 'Triangle', hint: 'Pick the three corners.', points: 3 },
  arc: { type: 'arc', group: 'shapes', section: 'Shapes', label: 'Arc', hint: 'Pick the start and end, then a point the arc passes through.', points: 3 },
  curve: { type: 'curve', group: 'shapes', section: 'Shapes', label: 'Curve', hint: 'Pick the start and end, then a point the curve passes through.', points: 3 },
  doubleCurve: { type: 'doubleCurve', group: 'shapes', section: 'Shapes', label: 'Double curve', hint: 'Pick the start and end, then the two bends.', points: 4 },
  text: { type: 'text', group: 'text', section: 'Text and notes', label: 'Text', hint: 'Pick where the text goes, then type it in the toolbar.', points: 1, text: 'Text' },
  note: { type: 'note', group: 'text', section: 'Text and notes', label: 'Note', hint: 'Pick the point to annotate, then type the note in the toolbar.', points: 1, text: 'Note' },
  priceNote: { type: 'priceNote', group: 'text', section: 'Text and notes', label: 'Price note', hint: 'Pick the price to label, then where the label goes.', points: 2 },
  pin: { type: 'pin', group: 'text', section: 'Text and notes', label: 'Pin', hint: 'Pick the spot to pin. Type a label in the toolbar if you want one.', points: 1, text: '' },
  table: { type: 'table', group: 'text', section: 'Text and notes', label: 'Table', hint: 'Pick where the table goes, then fill it in from the toolbar.', points: 1, text: DEFAULT_TABLE_TEXT },
  callout: { type: 'callout', group: 'text', section: 'Text and notes', label: 'Callout', hint: 'Pick the point to annotate, then where the label goes.', points: 2, text: 'Callout' },
  comment: { type: 'comment', group: 'text', section: 'Text and notes', label: 'Comment', hint: 'Pick where the comment goes, then type it in the toolbar.', points: 1, text: 'Comment' },
  priceLabel: { type: 'priceLabel', group: 'text', section: 'Text and notes', label: 'Price label', hint: 'Pick the price to label.', points: 1 },
  signpost: { type: 'signpost', group: 'text', section: 'Text and notes', label: 'Signpost', hint: 'Pick the bar to mark, then type the text in the toolbar.', points: 1, text: 'Signpost' },
  flag: { type: 'flag', group: 'text', section: 'Text and notes', label: 'Flag mark', hint: 'Pick the bar to flag.', points: 1 },
  image: { type: 'image', group: 'text', section: 'Content', label: 'Image', hint: 'Pick where the picture goes, then choose it in the toolbar.', points: 1 },
  post: { type: 'post', group: 'text', section: 'Content', label: 'Post', hint: 'Pick the point the post is about, then paste its link in the toolbar.', points: 1, text: '' },
  idea: { type: 'idea', group: 'text', section: 'Content', label: 'Idea', hint: 'Pick the point your idea is about, then write it in the toolbar.', points: 1, text: 'Idea\nWhat do you expect, and why?' },
  emoji: { type: 'emoji', group: 'text', section: 'Content', label: 'Emoji', hint: 'Pick where the emoji goes. Choose another one in the toolbar.', points: 1, text: '🚀' },
  measure: { type: 'measure', label: 'Measure', hint: 'Pick two points to measure the price change, the bars and the time between them. The next click clears it.', points: 2, transient: true },
  zoomArea: { type: 'zoomArea', label: 'Zoom in', hint: 'Pick the first and last bar to zoom in on.', points: 2, transient: true },
};

export const DRAWING_TYPES: readonly DrawingType[] = Object.keys(DRAWING_TOOL_META) as DrawingType[];

/** The view tools (measure, zoom in): armed like a drawing tool, but nothing is stored. */
export const VIEW_TOOL_TYPES: readonly DrawingType[] = DRAWING_TYPES.filter((type) => DRAWING_TOOL_META[type].transient === true);

/** One heading of a tool menu and the tools under it. */
export interface DrawingToolSection {
  title: string;
  tools: DrawingType[];
}

/** The tools of a rail group, split into the headings of its menu, in menu order. */
export function toolSections(group: DrawingToolGroup): DrawingToolSection[] {
  const out: DrawingToolSection[] = [];
  for (const type of DRAWING_TYPES) {
    const meta = DRAWING_TOOL_META[type];
    if (meta.group !== group) continue;
    const title = meta.section ?? DRAWING_TOOL_GROUP_LABELS[group];
    const section = out.find((entry) => entry.title === title);
    if (section) section.tools.push(type);
    else out.push({ title, tools: [type] });
  }
  return out;
}

/** Points a stored drawing of this type must have at least. */
export function requiredPoints(type: DrawingType): number {
  const meta = DRAWING_TOOL_META[type];
  return meta.stored ?? meta.points;
}

/** Points a stored drawing of this type may have at most. */
export function maxPoints(type: DrawingType): number {
  const meta = DRAWING_TOOL_META[type];
  if (meta.freehand) return MAX_FREEHAND_POINTS;
  if (meta.open) return MAX_OPEN_POINTS;
  return meta.stored ?? meta.points;
}

export interface DrawingPoint {
  /** unix ms UTC */
  time: number;
  price: number;
}

export type LineStyle = 'solid' | 'dashed' | 'dotted';

/** Where a label sits along its line. */
export type TextAlign = 'left' | 'center' | 'right';
export const TEXT_ALIGNS: readonly TextAlign[] = ['left', 'center', 'right'];

/** The horizontal levels: their line shows its price (which can be left off), and they sit at a price rounded to the tick. */
export const LEVEL_TYPES: readonly DrawingType[] = ['hline', 'hray'];

/** Whether drawings of `type` are a horizontal level (see `LEVEL_TYPES`). */
export function isLevelType(type: DrawingType): boolean {
  return LEVEL_TYPES.includes(type);
}

/** Whether what a drawing of `type` shows is its text (a text, note, table, post, idea, emoji…), typed in the toolbar. */
export function isTextTool(type: DrawingType): boolean {
  return DRAWING_TOOL_META[type].text !== undefined;
}

/**
 * Whether a drawing of `type` can carry a label: text on its line or by its shape, in a colour and
 * a place of its own. Every drawing can, but the text tools (their text is what they show), a
 * picture and the view tools.
 */
export function takesLabel(type: DrawingType): boolean {
  return !isTextTool(type) && type !== 'image' && DRAWING_TOOL_META[type].transient !== true;
}

/** Whether the chart shows `drawing` while it is on `interval`: not hidden, and not limited to other intervals. */
export function isDrawingShown(drawing: Pick<Drawing, 'hidden' | 'intervals'>, interval: string): boolean {
  if (drawing.hidden === true) return false;
  return drawing.intervals === undefined || drawing.intervals.includes(interval);
}

/** Serialisable. Stored per symbol in chart state and in saved layouts. */
export interface Drawing {
  id: string;
  type: DrawingType;
  /** Length matches DRAWING_TOOL_META[type].points. */
  points: DrawingPoint[];
  /** CSS colour. */
  color: string;
  /** 1..4 CSS px */
  lineWidth: number;
  lineStyle: LineStyle;
  /** Locked drawings render but cannot be moved or reshaped (they can still be selected and deleted). */
  locked?: boolean;
  /**
   * Text of a text tool (text, note, callout, emoji…), or the label of any other drawing that takes
   * one (see `takesLabel`). At most MAX_DRAWING_TEXT characters. Lines are separated by `\n`; a
   * table's cells by tabs. A post keeps its author on the first line and what it says on the rest;
   * an idea its title on the first line.
   */
  text?: string;
  /**
   * A label's colour (the chart's text colour when absent) and where it sits (left when absent):
   * along the line of a level or a line, and above the shape of anything else.
   */
  textColor?: string;
  textAlign?: TextAlign;
  /** Horizontal level and ray: leave the price label off the line. */
  hidePrice?: boolean;
  /** Kept but not shown on the chart, until it is shown again. */
  hidden?: boolean;
  /**
   * The intervals it is shown on (see `INTERVALS`), in interval order. Absent: shown on all of them.
   * It is never empty, and never lists every interval.
   */
  intervals?: string[];
  /** Image tool: the id of its picture (see `pictureId`). The picture itself is kept by the app's picture store. */
  image?: string;
  /** Image tool: width on screen in CSS px (MIN_IMAGE_SIZE..MAX_IMAGE_SIZE). */
  size?: number;
  /** Post tool: the https link to the post. */
  link?: string;
  /**
   * Bars pattern: the copied bars, four numbers per bar (open, high, low, close), oldest first.
   * Each number is a position between the drawing's two points: 0 is the price of the first
   * point (the lowest low when copied) and 1 the price of the second (the highest high). The
   * bars are spread evenly between the two points' times.
   */
  bars?: number[];
}

/** Longest text a drawing keeps. */
export const MAX_DRAWING_TEXT = 500;
/** Longest data URL of one picture (about 220 kB of picture). Pictures are scaled down to fit when they are chosen. */
export const MAX_DRAWING_IMAGE = 300_000;
/** Narrowest / widest / default an image is shown, in CSS px. */
export const MIN_IMAGE_SIZE = 48;
export const MAX_IMAGE_SIZE = 800;
export const DEFAULT_IMAGE_SIZE = 220;
/** Longest link a post keeps. */
export const MAX_DRAWING_LINK = 300;
/** Most bars a bars pattern copies. */
export const MAX_PATTERN_BARS = 200;
/** Most rows and columns of a table. */
export const MAX_TABLE_ROWS = 10;
export const MAX_TABLE_COLUMNS = 6;

/** One bar, as drawing tools that read the data (regression trend, anchored VWAP, volume profiles) see it. */
export interface DrawingBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DrawingStyle {
  color: string;
  lineWidth: number;
  lineStyle: LineStyle;
}

/**
 * Coordinate transforms for the main price pane, provided by the chart engine.
 * All pixel values are CSS pixels relative to the top-left of the price pane's plot area.
 */
export interface CoordSpace {
  /** Width / height of the price pane's plot area (excludes the price axis and time axis). */
  width: number;
  height: number;
  /**
   * Time -> x. Times between bars interpolate; times before the first bar or after the last bar
   * extrapolate using the nominal interval, so drawings can extend into empty space.
   */
  timeToX(time: number): number;
  /** Inverse of timeToX (also extrapolates). */
  xToTime(x: number): number;
  priceToY(price: number): number;
  yToPrice(y: number): number;
  /**
   * Magnet: if a candle's open/high/low/close is within `radius` px of (x, y), returns that exact
   * data point; otherwise null. Returns null when magnet mode is off.
   */
  snap(x: number, y: number, radius: number): DrawingPoint | null;
  /** Smallest price increment of the charted symbol; hline / hray prices are rounded to it. */
  minTick: number;
  /**
   * Optional: nominal duration of one bar in ms (INTERVAL_MS of the charted interval). The drawing
   * layer uses it to nudge a selected drawing by exactly one bar with the arrow keys; when absent
   * it nudges by a fixed pixel step instead.
   */
  barStep?: number;
  /**
   * Optional: the loaded bars with open time in [from, to], oldest first. Tools that read the data
   * (regression trend, anchored VWAP) fall back to a plain line without it.
   */
  bars?(from: number, to: number): readonly DrawingBar[];
}

/** Pointer event in price-pane plot coordinates (CSS px). */
export interface DrawingPointer {
  x: number;
  y: number;
  pointerType: 'mouse' | 'touch' | 'pen';
  shiftKey: boolean;
}

export interface DrawingKey {
  key: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

export interface DrawingLayerTheme {
  /** Colour for selection handles and outlines. */
  selection: string;
  /** Background behind handles (the chart background). */
  background: string;
  /** Text colour and font for labels drawn on the canvas (e.g. hline price, fib levels). */
  text: string;
  font: string;
}

export type DrawingChangeKind = 'add' | 'update' | 'remove';

/** Callbacks the drawing layer uses to talk to whoever owns it (the chart engine). */
export interface DrawingLayerHost {
  /** Current transforms, or null while the chart has no data / zero size. */
  coords(): CoordSpace | null;
  /** Ask the engine to repaint on the next animation frame. */
  requestRender(): void;
  theme(): DrawingLayerTheme;
  /**
   * The drawing list changed through user interaction. Called once per completed gesture
   * (a finished creation, a finished drag, a delete) — NOT on every pointer move.
   * `drawings` is a new array; unchanged drawings keep their object identity.
   */
  onChange(drawings: Drawing[], change: { kind: DrawingChangeKind; id: string }): void;
  onSelect(id: string | null): void;
  /** A creation finished or was cancelled, so the owner should switch the armed tool back to 'cursor'. */
  onToolDone(): void;
  /** Optional: the zoom tool picked the time range [from, to] (from <= to) to show. */
  onZoomRange?(from: number, to: number): void;
  /**
   * Optional: formats a price for labels painted on the canvas (hline price, fib levels). When
   * absent the layer formats with the decimals implied by `CoordSpace.minTick`.
   */
  formatPrice?(price: number): string;
}

/**
 * Owns drawing interaction and painting for the price pane. Implemented in
 * src/chart/drawings and created with `createDrawingLayer(host)`.
 *
 * Event routing contract with the chart engine:
 *  - The engine forwards every pointer event that starts inside the price pane plot area to the
 *    layer FIRST. If the method returns true the event is consumed and the engine must not pan,
 *    zoom or move its own selection. If it returns false the engine handles it normally.
 *  - While `isBusy()` is true (a creation or drag is in progress) the engine forwards all pointer
 *    moves/ups to the layer even if they leave the plot area, and suppresses its own gestures.
 *  - Keyboard users place points through the engine's keyboard crosshair: the engine calls
 *    pointerMove + pointerDown + pointerUp at the crosshair position with pointerType 'mouse'.
 */
export interface DrawingLayer {
  /** Replace all drawings (from the store). Keeps the selection if that id still exists. */
  setDrawings(drawings: readonly Drawing[]): void;
  getDrawings(): Drawing[];

  /** Arm a tool. Switching tools cancels any in-progress creation. */
  setTool(tool: DrawingTool): void;
  getTool(): DrawingTool;

  setSelected(id: string | null): void;
  getSelected(): string | null;

  /** Style applied to newly created drawings. */
  setDefaultStyle(style: DrawingStyle): void;

  /**
   * Eraser mode (only while the tool is 'cursor'): a press on a drawing removes it instead of
   * selecting it, reported as onChange('remove'). Locked drawings are not removed.
   */
  setEraser(on: boolean): void;

  /**
   * Stay in drawing mode: a finished drawing leaves its tool armed for the next one (no
   * `onToolDone`). Escape still returns to the cursor. View tools always finish.
   */
  setKeepTool(on: boolean): void;

  /** Lock all: every drawing behaves as locked (selectable and deletable, but not movable). */
  setLockAll(on: boolean): void;

  /** True while a finished measurement is shown (Escape then belongs to the layer). */
  hasMeasurement(): boolean;
  /** Takes the shown measurement away: it describes the series it was made on, and no other. */
  clearMeasurement(): void;

  pointerDown(p: DrawingPointer): boolean;
  pointerMove(p: DrawingPointer): boolean;
  pointerUp(p: DrawingPointer): boolean;
  /** Pointer capture lost / gesture aborted: revert any in-progress drag, keep a half-made creation armed. */
  pointerCancel(): void;
  /**
   * Escape cancels an in-progress creation (or deselects); Delete/Backspace removes the selected
   * drawing; arrow keys nudge the selected drawing by one bar / one tick (Shift = 10x).
   * Returns true if consumed.
   */
  keyDown(e: DrawingKey): boolean;

  /** CSS cursor for this position ('crosshair' while a tool is armed, 'move', 'grab', 'ns-resize'...) or null for the engine default. */
  cursorAt(x: number, y: number): string | null;
  /** True while creating a drawing or dragging one. */
  isBusy(): boolean;

  /**
   * Paint all drawings, the in-progress preview and selection handles. The engine calls this with
   * `ctx` already scaled for devicePixelRatio, translated so (0,0) is the plot area's top-left, and
   * clipped to the plot area. Must restore any ctx state it changes.
   */
  render(ctx: CanvasRenderingContext2D): void;
}
