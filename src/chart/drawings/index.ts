/**
 * Public surface of the drawing layer. The chart engine imports `createDrawingLayer`; the UI uses
 * the pure helpers (`createDrawing`, `describeDrawing`, `hitTestDrawing`, …). Contracts live in
 * ./types and are imported from there directly.
 */
export { createDrawingLayer } from './layer';
export {
  CREATE_DRAG_THRESHOLD,
  HIT_TOLERANCE_MOUSE,
  HIT_TOLERANCE_TOUCH,
  SNAP_RADIUS_MOUSE,
  SNAP_RADIUS_TOUCH,
} from './layer';
export { describeDrawing } from './describe';
export { canMoveInStack, copyDrawing, createDrawing, isDegenerate, moveInStack, nudgeDrawing, roundToTick, tickDecimals, withHiddenDrawings } from './edit';
export type { StackMove } from './edit';
export { FIB_LEVELS, HANDLE_RADIUS, fibLevels, handlePositions, hitTestDrawing } from './geometry';
export type { DrawingHit, FibLevelPrice, Pt } from './geometry';
export { dashPattern, fibLabel, renderDrawing, renderHandles } from './render';
export type { DrawingPaintState, PriceFormatter } from './render';
