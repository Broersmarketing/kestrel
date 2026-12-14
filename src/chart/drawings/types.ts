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
  | 'anchoredVwap'
  | 'priceRange'
  | 'dateRange'
  | 'dateAndPriceRange'
  | 'brush'
  | 'highlighter'
  | 'arrow'
  | 'arrowMarkUp'
  | 'arrowMarkDown'
  | 'rect'
  | 'rotatedRect'
  | 'path'
  | 'polyline'
  | 'circle'
  | 'ellipse'
  | 'triangle'
  | 'arc'
  | 'curve'
  | 'doubleCurve'
  | 'text'
  | 'note'
  | 'callout'
  | 'comment'
  | 'priceLabel'
  | 'priceNote'
  | 'signpost'
  | 'flag'
  | 'emoji';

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
  group: DrawingToolGroup;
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
}

/** Most points kept for an `open` tool. */
export const MAX_OPEN_POINTS = 100;
/** Most points kept for a `freehand` tool. */
export const MAX_FREEHAND_POINTS = 2000;

export const DRAWING_TOOL_META: Record<DrawingType, DrawingToolMeta> = {
  trendline: { type: 'trendline', group: 'lines', label: 'Trend line', hint: 'Pick two points to connect.', points: 2 },
  ray: { type: 'ray', group: 'lines', label: 'Ray', hint: 'Pick a start point, then a direction. The line extends to the right.', points: 2 },
  infoLine: { type: 'infoLine', group: 'lines', label: 'Info line', hint: 'Pick two points. The label shows the price change, bars and angle.', points: 2 },
  extendedLine: { type: 'extendedLine', group: 'lines', label: 'Extended line', hint: 'Pick two points. The line extends both ways.', points: 2 },
  trendAngle: { type: 'trendAngle', group: 'lines', label: 'Trend angle', hint: 'Pick two points. The label shows the angle of the line.', points: 2 },
  hline: { type: 'hline', group: 'lines', label: 'Horizontal level', hint: 'Pick a price for a support or resistance level.', points: 1 },
  hray: { type: 'hray', group: 'lines', label: 'Horizontal ray', hint: 'Pick a start point. The level extends to the right.', points: 1 },
  vline: { type: 'vline', group: 'lines', label: 'Vertical line', hint: 'Pick a time to mark.', points: 1 },
  parallelChannel: { type: 'parallelChannel', group: 'lines', label: 'Parallel channel', hint: 'Pick two points for the first line, then a third for the channel width.', points: 3 },
  regressionTrend: { type: 'regressionTrend', group: 'lines', label: 'Regression trend', hint: 'Pick the first and last bar. Shows the regression line and a two standard deviation channel.', points: 2 },
  flatTopBottom: { type: 'flatTopBottom', group: 'lines', label: 'Flat top/bottom', hint: 'Pick two points for the sloped line, then a third for the flat level.', points: 3 },
  disjointChannel: { type: 'disjointChannel', group: 'lines', label: 'Disjoint channel', hint: 'Pick two points for the first line, then where the mirrored second line starts.', points: 3 },
  pitchfork: { type: 'pitchfork', group: 'lines', label: 'Pitchfork', hint: 'Pick the pivot, then the high and low of the swing.', points: 3 },
  schiffPitchfork: { type: 'schiffPitchfork', group: 'lines', label: 'Schiff pitchfork', hint: 'Pick the pivot, then the high and low of the swing.', points: 3 },
  modifiedSchiffPitchfork: { type: 'modifiedSchiffPitchfork', group: 'lines', label: 'Modified Schiff pitchfork', hint: 'Pick the pivot, then the high and low of the swing.', points: 3 },
  insidePitchfork: { type: 'insidePitchfork', group: 'lines', label: 'Inside pitchfork', hint: 'Pick the pivot, then the high and low of the swing.', points: 3 },
  fib: { type: 'fib', group: 'fib', label: 'Fibonacci retracement', hint: 'Pick the start and end of a move.', points: 2 },
  fibExtension: { type: 'fibExtension', group: 'fib', label: 'Trend-based Fib extension', hint: 'Pick the start and end of a move, then the end of the pullback.', points: 3 },
  fibChannel: { type: 'fibChannel', group: 'fib', label: 'Fib channel', hint: 'Pick two points for the base line, then a third for the channel width.', points: 3 },
  fibTimeZone: { type: 'fibTimeZone', group: 'fib', label: 'Fib time zone', hint: 'Pick two points one time unit apart.', points: 2 },
  fibFan: { type: 'fibFan', group: 'fib', label: 'Fib speed resistance fan', hint: 'Pick the start and end of a move.', points: 2 },
  fibTimeExtension: { type: 'fibTimeExtension', group: 'fib', label: 'Trend-based Fib time', hint: 'Pick the start and end of a move, then the end of the pullback.', points: 3 },
  fibCircles: { type: 'fibCircles', group: 'fib', label: 'Fib circles', hint: 'Pick two points across the base circle.', points: 2 },
  fibSpiral: { type: 'fibSpiral', group: 'fib', label: 'Fib spiral', hint: 'Pick the centre, then the start of the spiral.', points: 2 },
  fibArcs: { type: 'fibArcs', group: 'fib', label: 'Fib speed resistance arcs', hint: 'Pick the start and end of a move.', points: 2 },
  fibWedge: { type: 'fibWedge', group: 'fib', label: 'Fib wedge', hint: 'Pick the apex, then the two edges of the wedge.', points: 3 },
  pitchfan: { type: 'pitchfan', group: 'fib', label: 'Pitchfan', hint: 'Pick the pivot, then the high and low of the swing.', points: 3 },
  gannBox: { type: 'gannBox', group: 'fib', label: 'Gann box', hint: 'Pick two opposite corners.', points: 2 },
  gannSquare: { type: 'gannSquare', group: 'fib', label: 'Gann square', hint: 'Pick two opposite corners.', points: 2 },
  gannFan: { type: 'gannFan', group: 'fib', label: 'Gann fan', hint: 'Pick the pivot, then the 1x1 point.', points: 2 },
  xabcd: { type: 'xabcd', group: 'patterns', label: 'XABCD pattern', hint: 'Pick the points X, A, B, C and D.', points: 5 },
  cypher: { type: 'cypher', group: 'patterns', label: 'Cypher pattern', hint: 'Pick the points X, A, B, C and D.', points: 5 },
  headShoulders: { type: 'headShoulders', group: 'patterns', label: 'Head and shoulders', hint: 'Pick seven points: start, left shoulder, neckline, head, neckline, right shoulder, end.', points: 7 },
  abcd: { type: 'abcd', group: 'patterns', label: 'ABCD pattern', hint: 'Pick the points A, B, C and D.', points: 4 },
  trianglePattern: { type: 'trianglePattern', group: 'patterns', label: 'Triangle pattern', hint: 'Pick four alternating highs and lows.', points: 4 },
  threeDrives: { type: 'threeDrives', group: 'patterns', label: 'Three drives pattern', hint: 'Pick the start, then the end of each drive and pullback: six points.', points: 6 },
  elliottImpulse: { type: 'elliottImpulse', group: 'patterns', label: 'Elliott impulse wave (12345)', hint: 'Pick the start, then the ends of waves 1 to 5.', points: 6 },
  elliottCorrection: { type: 'elliottCorrection', group: 'patterns', label: 'Elliott correction wave (ABC)', hint: 'Pick the start, then the ends of waves A, B and C.', points: 4 },
  elliottTriangle: { type: 'elliottTriangle', group: 'patterns', label: 'Elliott triangle wave (ABCDE)', hint: 'Pick the start, then the ends of waves A to E.', points: 6 },
  elliottDoubleCombo: { type: 'elliottDoubleCombo', group: 'patterns', label: 'Elliott double combo wave (WXY)', hint: 'Pick the start, then the ends of waves W, X and Y.', points: 4 },
  elliottTripleCombo: { type: 'elliottTripleCombo', group: 'patterns', label: 'Elliott triple combo wave (WXYXZ)', hint: 'Pick the start, then the ends of waves W, X, Y, X and Z.', points: 6 },
  cyclicLines: { type: 'cyclicLines', group: 'patterns', label: 'Cyclic lines', hint: 'Pick two points one cycle apart.', points: 2 },
  timeCycles: { type: 'timeCycles', group: 'patterns', label: 'Time cycles', hint: 'Pick the start and end of one cycle.', points: 2 },
  sineLine: { type: 'sineLine', group: 'patterns', label: 'Sine line', hint: 'Pick a peak, then the next trough.', points: 2 },
  longPosition: { type: 'longPosition', group: 'forecast', label: 'Long position', hint: 'Pick the entry. Drag the target and stop to adjust.', points: 1, stored: 3 },
  shortPosition: { type: 'shortPosition', group: 'forecast', label: 'Short position', hint: 'Pick the entry. Drag the target and stop to adjust.', points: 1, stored: 3 },
  forecast: { type: 'forecast', group: 'forecast', label: 'Forecast', hint: 'Pick the start, then where you expect the price to go.', points: 2 },
  anchoredVwap: { type: 'anchoredVwap', group: 'forecast', label: 'Anchored VWAP', hint: 'Pick the bar to anchor the volume-weighted average price to.', points: 1 },
  priceRange: { type: 'priceRange', group: 'forecast', label: 'Price range', hint: 'Pick two prices to measure.', points: 2 },
  dateRange: { type: 'dateRange', group: 'forecast', label: 'Date range', hint: 'Pick two times to measure.', points: 2 },
  dateAndPriceRange: { type: 'dateAndPriceRange', group: 'forecast', label: 'Date and price range', hint: 'Pick two opposite corners to measure.', points: 2 },
  brush: { type: 'brush', group: 'shapes', label: 'Brush', hint: 'Press and drag to draw.', points: 1, freehand: true },
  highlighter: { type: 'highlighter', group: 'shapes', label: 'Highlighter', hint: 'Press and drag to highlight.', points: 1, freehand: true },
  arrow: { type: 'arrow', group: 'shapes', label: 'Arrow', hint: 'Pick the start and the tip of the arrow.', points: 2 },
  arrowMarkUp: { type: 'arrowMarkUp', group: 'shapes', label: 'Arrow mark up', hint: 'Pick where the arrow points to.', points: 1 },
  arrowMarkDown: { type: 'arrowMarkDown', group: 'shapes', label: 'Arrow mark down', hint: 'Pick where the arrow points to.', points: 1 },
  rect: { type: 'rect', group: 'shapes', label: 'Rectangle', hint: 'Pick two opposite corners of a price zone.', points: 2 },
  rotatedRect: { type: 'rotatedRect', group: 'shapes', label: 'Rotated rectangle', hint: 'Pick two points for one side, then a third for the width.', points: 3 },
  path: { type: 'path', group: 'shapes', label: 'Path', hint: 'Pick points along the path. Click the last point again or press Escape to finish.', points: 2, open: true },
  polyline: { type: 'polyline', group: 'shapes', label: 'Polyline', hint: 'Pick points along the line. Click the last point again or press Escape to finish.', points: 2, open: true },
  circle: { type: 'circle', group: 'shapes', label: 'Circle', hint: 'Pick the centre, then a point on the edge.', points: 2 },
  ellipse: { type: 'ellipse', group: 'shapes', label: 'Ellipse', hint: 'Pick two opposite corners of the ellipse.', points: 2 },
  triangle: { type: 'triangle', group: 'shapes', label: 'Triangle', hint: 'Pick the three corners.', points: 3 },
  arc: { type: 'arc', group: 'shapes', label: 'Arc', hint: 'Pick the start and end, then a point the arc passes through.', points: 3 },
  curve: { type: 'curve', group: 'shapes', label: 'Curve', hint: 'Pick the start and end, then a point the curve passes through.', points: 3 },
  doubleCurve: { type: 'doubleCurve', group: 'shapes', label: 'Double curve', hint: 'Pick the start and end, then the two bends.', points: 4 },
  text: { type: 'text', group: 'text', label: 'Text', hint: 'Pick where the text goes, then type it in the toolbar.', points: 1, text: 'Text' },
  note: { type: 'note', group: 'text', label: 'Note', hint: 'Pick the point to annotate, then type the note in the toolbar.', points: 1, text: 'Note' },
  callout: { type: 'callout', group: 'text', label: 'Callout', hint: 'Pick the point to annotate, then where the label goes.', points: 2, text: 'Callout' },
  comment: { type: 'comment', group: 'text', label: 'Comment', hint: 'Pick where the comment goes, then type it in the toolbar.', points: 1, text: 'Comment' },
  priceLabel: { type: 'priceLabel', group: 'text', label: 'Price label', hint: 'Pick the price to label.', points: 1 },
  priceNote: { type: 'priceNote', group: 'text', label: 'Price note', hint: 'Pick the price to label, then where the label goes.', points: 2 },
  signpost: { type: 'signpost', group: 'text', label: 'Signpost', hint: 'Pick the bar to mark, then type the text in the toolbar.', points: 1, text: 'Signpost' },
  flag: { type: 'flag', group: 'text', label: 'Flag mark', hint: 'Pick the bar to flag.', points: 1 },
  emoji: { type: 'emoji', group: 'text', label: 'Emoji', hint: 'Pick where the emoji goes. Choose another one in the toolbar.', points: 1, text: '🚀' },
};

export const DRAWING_TYPES: readonly DrawingType[] = Object.keys(DRAWING_TOOL_META) as DrawingType[];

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
  /** Text of a text tool (text, note, callout, emoji…). At most MAX_DRAWING_TEXT characters. */
  text?: string;
}

/** Longest text a drawing keeps. */
export const MAX_DRAWING_TEXT = 500;

/** One bar, as drawing tools that read the data (regression trend, anchored VWAP) see it. */
export interface DrawingBar {
  time: number;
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
