import { DRAWING_TOOL_META } from '../../chart/drawings/types';
import { selectDrawings, useChartStore } from '../../store';
import { Button, Icon, Kbd } from '../../ui';
import { TOOL_ICONS, isViewTool, showDrawings } from './lib/drawingCommands';
import { useChartView } from './viewStore';

/**
 * Unobtrusive status line over the bottom-left of the price pane.
 *
 * - While a drawing tool is armed: the tool's hint, a Cancel button, and (when the chart surface
 *   has keyboard focus) how to place points with the keyboard.
 * - While drawings are hidden and the symbol has some: how many are hidden, with a Show button.
 *
 * It is a polite live region, so arming a tool announces what to do next.
 */
export function ToolHint() {
  const tool = useChartStore((state) => state.activeTool);
  const drawingsVisible = useChartStore((state) => state.drawingsVisible);
  const drawingCount = useChartStore((state) => selectDrawings(state).length);
  const keyboardFocus = useChartView((state) => state.keyboardFocus);
  const layout = useChartView((state) => state.layout);

  const pricePane = layout?.panes[0];
  // With a single pane the zoom controls sit at the bottom of the price pane: stay above them.
  const overZoomControls = layout !== null && layout.panes.length === 1;
  const armed = tool !== 'cursor' && (drawingsVisible || isViewTool(tool));
  const hiddenNote = !armed && !drawingsVisible && drawingCount > 0;

  return (
    <div
      className="k-tool-hint"
      role="status"
      data-lift={overZoomControls ? '' : undefined}
      // Physical offsets on purpose: they mirror the canvas geometry.
      style={{ top: pricePane ? pricePane.top + pricePane.height - 8 : undefined, left: 8, maxWidth: layout ? Math.max(0, layout.plotWidth - 16) : undefined }}
    >
      {armed ? (
        <div className="k-tool-hint__body">
          <Icon name={TOOL_ICONS[tool]} size={14} />
          <span className="k-tool-hint__text">
            <strong>{DRAWING_TOOL_META[tool].label}.</strong> {DRAWING_TOOL_META[tool].hint}
            {keyboardFocus ? ' Arrow keys move the crosshair, Enter places a point.' : null}
          </span>
          <Button size="sm" variant="ghost" className="k-tool-hint__cancel" aria-label={isViewTool(tool) ? 'Cancel' : 'Cancel drawing'} aria-keyshortcuts="Escape" onClick={() => useChartStore.getState().setActiveTool('cursor')}>
            Cancel
            <Kbd>Esc</Kbd>
          </Button>
        </div>
      ) : hiddenNote ? (
        <div className="k-tool-hint__body">
          <Icon name="eye-off" size={14} />
          <span className="k-tool-hint__text">
            {drawingCount} {drawingCount === 1 ? 'drawing is' : 'drawings are'} hidden.
          </span>
          <Button size="sm" variant="ghost" onClick={showDrawings}>
            Show
          </Button>
        </div>
      ) : null}
    </div>
  );
}
