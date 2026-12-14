import { useChartStore } from '../../store';
import { Button, IconButton } from '../../ui';
import { useChartView } from './viewStore';
import './ZoomControls.css';

const ZOOM_STEP = 1.25;
/** Below this plot size only the "Latest" button is shown; the keyboard and gestures still zoom. */
const MIN_PLOT_WIDTH = 260;
const MIN_PLOT_HEIGHT = 150;
/** Below this plot width (or bottom pane height) the group shrinks and moves out of the way. */
const CRAMPED_PLOT_WIDTH = 520;
const CRAMPED_PANE_HEIGHT = 120;

/**
 * View controls along the bottom of the plot, above the time axis: zoom out, zoom in, reset view
 * and fit all in the centre (clear of the newest bars at the right edge), plus a "Latest" button
 * at the right that appears only while the newest bar is scrolled out of view. On a cramped plot
 * (a phone, a short bottom pane) the group is smaller and sits in the bottom-left corner, over the
 * oldest bars; when the bottom pane is a short indicator pane, the controls sit at the bottom of
 * the price pane instead so the indicator stays readable.
 */
export function ZoomControls() {
  const chart = useChartView((state) => state.chart);
  const ready = useChartView((state) => state.status === 'ready');
  const atRealtime = useChartView((state) => state.atRealtime);
  const layout = useChartView((state) => state.layout);
  if (!chart || !ready || !layout) return null;

  const lastPane = layout.panes[layout.panes.length - 1];
  const plotHeight = lastPane ? lastPane.top + lastPane.height : 0;
  const roomy = layout.plotWidth >= MIN_PLOT_WIDTH && plotHeight >= MIN_PLOT_HEIGHT;
  if (atRealtime && !roomy) return null;
  const cramped = layout.plotWidth < CRAMPED_PLOT_WIDTH || (lastPane ? lastPane.height < CRAMPED_PANE_HEIGHT : true);
  const size = cramped ? 'sm' : 'md';
  // A short indicator pane at the bottom would disappear under the controls, so they move up to
  // the bottom edge of the price pane, where they only cover the oldest volume bars.
  const pricePane = layout.panes[0];
  const liftOverPanes =
    lastPane && pricePane && lastPane !== pricePane && lastPane.height < CRAMPED_PANE_HEIGHT
      ? plotHeight - (pricePane.top + pricePane.height)
      : 0;

  /** A view change made here is deliberate, so the active range preset no longer describes the view. */
  const byHand = (action: () => void) => () => {
    action();
    useChartStore.getState().clearActiveRangePreset();
  };
  return (
    // Physical offsets on purpose: they mirror the canvas geometry (price axis on the right).
    <div className="k-zoom" data-cramped={cramped ? '' : undefined} style={{ left: 0, width: layout.plotWidth, bottom: layout.timeAxisHeight + liftOverPanes + 8 }}>
      {roomy ? (
        <div className="k-zoom__group" role="group" aria-label="Zoom and view">
          <IconButton size={size} icon="zoom-out" label="Zoom out" shortcut="-" onClick={byHand(() => chart.zoomBy(1 / ZOOM_STEP))} />
          <IconButton size={size} icon="zoom-in" label="Zoom in" shortcut="+" onClick={byHand(() => chart.zoomBy(ZOOM_STEP))} />
          <IconButton size={size} icon="refresh" label="Reset view" shortcut="r" onClick={byHand(() => chart.resetView())} />
          {/* On a cramped plot the range presets and pinch cover "fit all"; the button gives way. */}
          {cramped ? null : <IconButton icon="fit" label="Fit all loaded bars" onClick={byHand(() => chart.fitAll())} />}
        </div>
      ) : null}
      {atRealtime ? null : (
        <Button className="k-zoom__latest" variant="secondary" trailingIcon="jump-latest" onClick={() => chart.scrollToRealtime()}>
          Latest
        </Button>
      )}
    </div>
  );
}
