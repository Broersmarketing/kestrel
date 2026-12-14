/**
 * End-to-end checks of the public entry point with the real drawing layer: the routing contract
 * between the engine and the layer, exercised through DOM events only.
 */
import type { Drawing } from './drawings/types';
import type { ChartApi, ChartLayout, ChartSeriesMeta } from './types';
import { CHART_TYPES, FALLBACK_CHART_THEME, createChart, readChartTheme } from './index';
import type { ChartEnvironment } from './engine/test-utils';
import { fireKey, firePointer, fireWheel, installChartEnvironment, makeCandles } from './engine/test-utils';

const META: ChartSeriesMeta = { symbol: 'TEST', interval: '1m', pricePrecision: 2, minTick: 0.01 };

let env: ChartEnvironment;
let container: HTMLDivElement;
let chart: ChartApi;
let root: HTMLElement;
const candles = makeCandles(300);

function xOfBar(index: number): number {
  const plotWidth = (chart.getLayout() as ChartLayout).plotWidth;
  return plotWidth - (candles.length - 1 + 4 - index + 0.5) * 8;
}

function click(x: number, y: number): void {
  firePointer(root, 'pointermove', x, y);
  firePointer(root, 'pointerdown', x, y, { buttons: 1 });
  firePointer(root, 'pointerup', x, y);
}

beforeEach(() => {
  env = installChartEnvironment(800, 500);
  container = document.createElement('div');
  document.body.appendChild(container);
  chart = createChart(container, { theme: readChartTheme(container), magnet: false });
  root = container.firstElementChild as HTMLElement;
  chart.setData(candles, META);
  env.flushFrames();
});

afterEach(() => {
  chart.destroy();
  container.remove();
  env.restore();
});

describe('createChart with the real drawing layer', () => {
  it('re-exports the theme helpers and chart type list', () => {
    expect(readChartTheme()).toEqual(FALLBACK_CHART_THEME);
    expect(CHART_TYPES).toContain('candles');
    expect(root.getAttribute('aria-label')).toBe('Price chart');
  });

  it('places a horizontal level with one click and reports it', () => {
    const changes: { drawings: Drawing[]; kind: string }[] = [];
    const selections: (string | null)[] = [];
    let toolDone = 0;
    chart.on('drawingsChange', (drawings, change) => changes.push({ drawings, kind: change.kind }));
    chart.on('drawingSelect', (id) => selections.push(id));
    chart.on('toolDone', () => toolDone++);

    chart.setDrawingTool('hline');
    firePointer(root, 'pointermove', 300, 180);
    expect(root.style.cursor).toBe('crosshair');
    const before = chart.getVisibleRange();
    click(300, 180);

    expect(changes).toHaveLength(1);
    expect(changes[0].kind).toBe('add');
    const drawing = changes[0].drawings[0];
    expect(drawing.type).toBe('hline');
    expect(drawing.points).toHaveLength(1);
    expect(Number.isFinite(drawing.points[0].price)).toBe(true);
    expect(selections).toEqual([drawing.id]);
    expect(toolDone).toBe(1);
    // The click belonged to the layer: the chart did not pan.
    expect(chart.getVisibleRange()).toEqual(before);
    expect(() => env.flushFrames()).not.toThrow();
  });

  it('creates a trend line with two clicks and suppresses pan/zoom in between', () => {
    const added: Drawing[] = [];
    chart.on('drawingsChange', (drawings, change) => {
      if (change.kind === 'add') added.push(drawings[drawings.length - 1]);
    });
    chart.setDrawingTool('trendline');
    const before = chart.getVisibleRange();

    click(xOfBar(250), 150);
    expect(added).toHaveLength(0);
    // Half-made drawing: the wheel must not zoom and a drag must not pan.
    expect(fireWheel(root, 300, 200, { deltaY: -300 }).defaultPrevented).toBe(true);
    expect(chart.getVisibleRange()).toEqual(before);
    click(xOfBar(280), 210);

    expect(added).toHaveLength(1);
    const line = added[0];
    expect(line.type).toBe('trendline');
    expect(line.points[0].time).toBe(candles[250].time);
    expect(line.points[1].time).toBe(candles[280].time);
    expect(line.points[0].price).toBeGreaterThan(line.points[1].price);
    expect(chart.getVisibleRange()).toEqual(before);

    // With the tool done, the wheel zooms again.
    fireWheel(root, 300, 200, { deltaY: -300 });
    expect(chart.getVisibleRange()).not.toEqual(before);
    expect(() => env.flushFrames()).not.toThrow();
  });

  it('places points from the keyboard and deletes the selection with Delete', () => {
    const events: string[] = [];
    let latest: Drawing[] = [];
    chart.on('drawingsChange', (drawings, change) => {
      latest = drawings;
      events.push(change.kind);
    });
    chart.on('toolDone', () => events.push('toolDone'));

    chart.setDrawingTool('trendline');
    fireKey(root, 'Enter'); // show the crosshair on the newest bar
    fireKey(root, 'Enter'); // first point
    for (let i = 0; i < 6; i++) fireKey(root, 'ArrowLeft');
    fireKey(root, 'ArrowUp', { shiftKey: true });
    expect(events).toEqual([]);
    expect(fireKey(root, ' ').defaultPrevented).toBe(true); // second point

    expect(events).toEqual(['add', 'toolDone']);
    expect(latest).toHaveLength(1);
    const [a, b] = latest[0].points;
    expect(a.time).toBe(candles[299].time);
    expect(b.time).toBe(candles[293].time);
    expect(b.price).toBeGreaterThan(a.price);
    expect(a.price).toBeCloseTo(candles[299].close, 6);

    // The new drawing is selected: arrows nudge it, Delete removes it, Escape then does nothing.
    expect(fireKey(root, 'ArrowRight').defaultPrevented).toBe(true);
    expect(events).toEqual(['add', 'toolDone', 'update']);
    expect(latest[0].points[0].time).toBe(candles[299].time + 60_000);
    expect(fireKey(root, 'Delete').defaultPrevented).toBe(true);
    expect(events).toEqual(['add', 'toolDone', 'update', 'remove']);
    expect(latest).toHaveLength(0);
    expect(() => env.flushFrames()).not.toThrow();
  });

  it('Escape cancels an armed tool', () => {
    let toolDone = 0;
    chart.on('toolDone', () => toolDone++);
    chart.setDrawingTool('rect');
    expect(fireKey(root, 'Escape').defaultPrevented).toBe(true);
    expect(toolDone).toBe(1);
    // Back in cursor mode a drag pans again.
    const before = chart.getVisibleRange();
    firePointer(root, 'pointerdown', 300, 200, { buttons: 1 });
    firePointer(root, 'pointermove', 320, 200, { buttons: 1 });
    firePointer(root, 'pointermove', 420, 200, { buttons: 1 });
    firePointer(root, 'pointerup', 420, 200);
    expect(chart.getVisibleRange()).not.toEqual(before);
  });

  it('renders stored drawings and lets them be dragged without panning', () => {
    const mid = candles[270];
    const drawing: Drawing = {
      id: 'level',
      type: 'hline',
      points: [{ time: mid.time, price: mid.close }],
      color: '#4f8ff7',
      lineWidth: 2,
      lineStyle: 'dashed',
    };
    chart.setDrawings([drawing]);
    env.flushFrames();
    const selections: (string | null)[] = [];
    const updates: Drawing[][] = [];
    chart.on('drawingSelect', (id) => selections.push(id));
    chart.on('drawingsChange', (drawings, change) => {
      if (change.kind === 'update') updates.push(drawings);
    });

    // Find the line's y by probing where the cursor changes over it.
    const paneHeight = (chart.getLayout() as ChartLayout).panes[0].height;
    let lineY = -1;
    for (let y = 0; y < paneHeight; y++) {
      firePointer(root, 'pointermove', 300, y);
      if (root.style.cursor !== 'crosshair') {
        lineY = y;
        break;
      }
    }
    expect(lineY).toBeGreaterThan(0);

    const before = chart.getVisibleRange();
    firePointer(root, 'pointerdown', 300, lineY + 2, { buttons: 1 });
    firePointer(root, 'pointermove', 340, lineY - 30, { buttons: 1 });
    firePointer(root, 'pointerup', 340, lineY - 30);
    expect(selections).toEqual(['level']);
    expect(updates).toHaveLength(1);
    expect(updates[0][0].points[0].price).toBeGreaterThan(mid.close);
    expect(chart.getVisibleRange()).toEqual(before);
    expect(() => env.flushFrames()).not.toThrow();
  });
});
