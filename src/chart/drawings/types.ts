/**
 * Drawing-tool contracts shared by the drawing layer (src/chart/drawings), the chart engine
 * (src/chart), the stores and the UI.
 *
 * Drawings are anchored in DATA space (time + price), never pixels, so they survive zooming,
 * panning, resizing and switching interval.
 */

export type DrawingType = 'trendline' | 'ray' | 'hline' | 'vline' | 'rect' | 'fib';

/** 'cursor' means no drawing tool is armed: pointer input pans/zooms/selects. */
export type DrawingTool = 'cursor' | DrawingType;

export const DRAWING_TYPES: readonly DrawingType[] = ['trendline', 'ray', 'hline', 'vline', 'rect', 'fib'];

export interface DrawingToolMeta {
  type: DrawingType;
  /** Menu / tooltip label. */
  label: string;
  /** One-line hint shown while the tool is armed. */
  hint: string;
  /** How many anchor points the user places. */
  points: 1 | 2;
}

export const DRAWING_TOOL_META: Record<DrawingType, DrawingToolMeta> = {
  trendline: { type: 'trendline', label: 'Trend line', hint: 'Pick two points to connect.', points: 2 },
  ray: { type: 'ray', label: 'Ray', hint: 'Pick a start point, then a direction. The line extends to the right.', points: 2 },
  hline: { type: 'hline', label: 'Horizontal level', hint: 'Pick a price for a support or resistance level.', points: 1 },
  vline: { type: 'vline', label: 'Vertical line', hint: 'Pick a time to mark.', points: 1 },
  rect: { type: 'rect', label: 'Rectangle', hint: 'Pick two opposite corners of a price zone.', points: 2 },
  fib: { type: 'fib', label: 'Fibonacci retracement', hint: 'Pick the start and end of a move.', points: 2 },
};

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
  /** Smallest price increment of the charted symbol; hline prices are rounded to it. */
  minTick: number;
  /**
   * Optional: nominal duration of one bar in ms (INTERVAL_MS of the charted interval). The drawing
   * layer uses it to nudge a selected drawing by exactly one bar with the arrow keys; when absent
   * it nudges by a fixed pixel step instead.
   */
  barStep?: number;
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
