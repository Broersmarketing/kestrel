import { FALLBACK_NUDGE_PX } from './edit';
import { createDrawingLayer } from './layer';
import type { FakeCoords, FakeHost } from './test-utils';
import { BAR_MS, dataAt, drawingAt, key, makeCoords, makeCtx, makeHost, priceAt, ptr, timeAt } from './test-utils';
import type { Drawing, DrawingLayer, DrawingPointer, DrawingType } from './types';

const TWO_POINT: DrawingType[] = ['trendline', 'ray', 'rect', 'fib'];
const ONE_POINT: DrawingType[] = ['hline', 'vline'];

interface Rig {
  host: FakeHost;
  layer: DrawingLayer;
  space: FakeCoords;
}

function setup(space: FakeCoords = makeCoords()): Rig {
  const host = makeHost(space);
  return { host, layer: createDrawingLayer(host), space };
}

/** Move to a spot, then press and release there — exactly what the engine's keyboard placement does. */
function click(layer: DrawingLayer, x: number, y: number, extra: Partial<DrawingPointer> = {}): [boolean, boolean] {
  layer.pointerMove(ptr(x, y, extra));
  const down = layer.pointerDown(ptr(x, y, extra));
  const up = layer.pointerUp(ptr(x, y, extra));
  return [down, up];
}

/** Press at `from`, move through `via` points, release at `to`. */
function dragGesture(layer: DrawingLayer, from: [number, number], to: [number, number], extra: Partial<DrawingPointer> = {}): void {
  layer.pointerDown(ptr(from[0], from[1], extra));
  layer.pointerMove(ptr((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, extra));
  layer.pointerMove(ptr(to[0], to[1], extra));
  layer.pointerUp(ptr(to[0], to[1], extra));
}

/** Freezes drawings deeply so that any in-place mutation by the layer throws. */
function freeze(drawings: Drawing[]): Drawing[] {
  for (const d of drawings) {
    d.points.forEach((p) => Object.freeze(p));
    Object.freeze(d.points);
    Object.freeze(d);
  }
  return drawings;
}

describe('creating two-point drawings', () => {
  describe.each(TWO_POINT)('%s', (type) => {
    it('is created with click, move, click', () => {
      const { host, layer } = setup();
      layer.setTool(type);
      expect(layer.isBusy()).toBe(false);

      expect(click(layer, 100, 100)).toEqual([true, true]);
      expect(layer.isBusy()).toBe(true);
      expect(host.changes).toHaveLength(0);
      expect(layer.getTool()).toBe(type);

      expect(layer.pointerMove(ptr(180, 130))).toBe(true);
      expect(click(layer, 200, 160)).toEqual([true, true]);

      expect(host.changes).toHaveLength(1);
      const created = host.changes[0].drawings[0];
      expect(host.changes[0]).toMatchObject({ kind: 'add', id: created.id });
      expect(created.type).toBe(type);
      expect(created.points).toEqual([dataAt(100, 100), dataAt(200, 160)]);
      expect(created.id).toMatch(/^drw_/);
      expect(host.log).toEqual(['change:add', 'select:id', 'toolDone']);
      expect(host.selections).toEqual([created.id]);
      expect(layer.getSelected()).toBe(created.id);
      expect(layer.getTool()).toBe('cursor');
      expect(layer.isBusy()).toBe(false);
      expect(layer.getDrawings()).toEqual([created]);
    });

    it('is created with press, drag, release', () => {
      const { host, layer } = setup();
      layer.setTool(type);
      expect(layer.pointerDown(ptr(100, 100))).toBe(true);
      expect(layer.isBusy()).toBe(true);
      expect(layer.pointerMove(ptr(150, 130))).toBe(true);
      expect(host.changes).toHaveLength(0);
      expect(layer.pointerUp(ptr(200, 160))).toBe(true);

      expect(host.changes).toHaveLength(1);
      expect(host.changes[0].drawings[0].points).toEqual([dataAt(100, 100), dataAt(200, 160)]);
      expect(host.log).toEqual(['change:add', 'select:id', 'toolDone']);
      expect(layer.isBusy()).toBe(false);
    });

    it('treats a press that barely moves as the first click', () => {
      const { host, layer } = setup();
      layer.setTool(type);
      layer.pointerDown(ptr(100, 100));
      layer.pointerMove(ptr(103, 104));
      layer.pointerUp(ptr(103, 104));
      expect(host.changes).toHaveLength(0);
      expect(layer.isBusy()).toBe(true);
      expect(layer.getTool()).toBe(type);

      click(layer, 200, 160);
      expect(host.changes).toHaveLength(1);
      // The first anchor is where the press started, not where it was released.
      expect(host.changes[0].drawings[0].points).toEqual([dataAt(100, 100), dataAt(200, 160)]);
    });

    it('is cancelled by Escape after the first point', () => {
      const { host, layer } = setup();
      layer.setTool(type);
      click(layer, 100, 100);
      expect(layer.keyDown(key('Escape'))).toBe(true);
      expect(host.log).toEqual(['toolDone']);
      expect(host.changes).toHaveLength(0);
      expect(layer.getTool()).toBe('cursor');
      expect(layer.isBusy()).toBe(false);
      expect(layer.getDrawings()).toEqual([]);
    });

    it('discards a zero-length shape and keeps waiting for a real second point', () => {
      const { host, layer } = setup();
      layer.setTool(type);
      click(layer, 100, 100);
      click(layer, 100, 100);
      expect(host.changes).toHaveLength(0);
      expect(host.toolDone).toBe(0);
      expect(layer.getDrawings()).toEqual([]);
      expect(layer.getTool()).toBe(type);
      expect(layer.isBusy()).toBe(true);

      click(layer, 200, 160);
      expect(host.changes).toHaveLength(1);
      expect(host.changes[0].drawings[0].points).toEqual([dataAt(100, 100), dataAt(200, 160)]);
    });
  });

  it('discards a drag whose two ends the magnet collapses onto one candle value', () => {
    const { host, layer, space } = setup();
    space.magnets = [dataAt(104, 104)];
    layer.setTool('trendline');
    layer.pointerDown(ptr(100, 100));
    layer.pointerMove(ptr(108, 108));
    layer.pointerUp(ptr(109, 109));
    expect(host.changes).toHaveLength(0);
    expect(layer.getTool()).toBe('trendline');
  });

  it('discards a fib whose two prices are equal', () => {
    const { host, layer } = setup();
    layer.setTool('fib');
    click(layer, 100, 100);
    click(layer, 300, 100);
    expect(host.changes).toHaveLength(0);
    expect(layer.isBusy()).toBe(true);
  });

  it('lets the second point be placed by a press-drag-release after a first click', () => {
    const { host, layer } = setup();
    layer.setTool('trendline');
    click(layer, 100, 100);
    layer.pointerDown(ptr(150, 120));
    layer.pointerMove(ptr(220, 170));
    layer.pointerUp(ptr(220, 170));
    expect(host.changes[0].drawings[0].points).toEqual([dataAt(100, 100), dataAt(220, 170)]);
  });
});

describe('creating one-point drawings', () => {
  describe.each(ONE_POINT)('%s', (type) => {
    it('is placed on pointer up, where the pointer is released', () => {
      const { host, layer } = setup();
      layer.setTool(type);
      expect(layer.pointerMove(ptr(90, 90))).toBe(false);
      expect(layer.isBusy()).toBe(false);
      expect(layer.pointerDown(ptr(100, 100))).toBe(true);
      expect(layer.isBusy()).toBe(true);
      expect(host.changes).toHaveLength(0);
      expect(layer.pointerMove(ptr(120, 140))).toBe(true);
      expect(layer.pointerUp(ptr(120, 140))).toBe(true);

      expect(host.changes).toHaveLength(1);
      const created = host.changes[0].drawings[0];
      expect(created.type).toBe(type);
      expect(created.points).toEqual([dataAt(120, 140)]);
      expect(host.log).toEqual(['change:add', 'select:id', 'toolDone']);
      expect(layer.getSelected()).toBe(created.id);
      expect(layer.getTool()).toBe('cursor');
      expect(layer.isBusy()).toBe(false);
    });

    it('is cancelled by Escape while armed', () => {
      const { host, layer } = setup();
      layer.setTool(type);
      layer.pointerMove(ptr(100, 100));
      expect(layer.keyDown(key('Escape'))).toBe(true);
      expect(host.log).toEqual(['toolDone']);
      expect(layer.getTool()).toBe('cursor');
      expect(layer.getDrawings()).toEqual([]);
    });
  });

  it('rounds a horizontal level to the symbol tick', () => {
    const { host, layer } = setup(makeCoords({ minTick: 0.5 }));
    layer.setTool('hline');
    click(layer, 100, 101); // 174.75 under the pointer
    expect(host.changes[0].drawings[0].points[0].price).toBe(175);
  });
});

describe('tool handling', () => {
  it('applies the default style to new drawings', () => {
    const { host, layer } = setup();
    layer.setDefaultStyle({ color: '#e08a1e', lineWidth: 3, lineStyle: 'dashed' });
    layer.setTool('hline');
    click(layer, 100, 100);
    expect(host.changes[0].drawings[0]).toMatchObject({ color: '#e08a1e', lineWidth: 3, lineStyle: 'dashed' });
  });

  it('cancels an in-progress creation when the tool is switched, without calling the host', () => {
    const { host, layer } = setup();
    layer.setTool('trendline');
    click(layer, 100, 100);
    layer.setTool('rect');
    expect(layer.getTool()).toBe('rect');
    expect(layer.isBusy()).toBe(false);
    expect(host.log).toEqual([]);
    click(layer, 300, 300);
    click(layer, 400, 350);
    expect(host.changes[0].drawings[0]).toMatchObject({ type: 'rect', points: [dataAt(300, 300), dataAt(400, 350)] });
  });

  it('keeps an in-progress creation when the same tool is set again', () => {
    const { layer } = setup();
    layer.setTool('trendline');
    click(layer, 100, 100);
    layer.setTool('trendline');
    expect(layer.isBusy()).toBe(true);
  });

  it('keeps existing drawings and appends the new one', () => {
    const { host, layer } = setup();
    const existing = freeze([drawingAt('hline', [[100, 300]])]);
    layer.setDrawings(existing);
    layer.setTool('vline');
    click(layer, 200, 100);
    expect(host.changes[0].drawings).toHaveLength(2);
    expect(host.changes[0].drawings[0]).toBe(existing[0]);
  });

  it('survives the owner replacing the list from inside onChange', () => {
    const { host, layer } = setup();
    const original = host.onChange;
    host.onChange = (drawings, change) => {
      original(drawings, change);
      layer.setDrawings(drawings);
      layer.setTool('cursor');
    };
    layer.setTool('hline');
    click(layer, 100, 100);
    expect(layer.getDrawings()).toHaveLength(1);
    expect(layer.getSelected()).toBe(host.changes[0].id);
    expect(host.log).toEqual(['change:add', 'select:id', 'toolDone']);
  });

  it('keeps the tool armed when the pointer is cancelled, dropping only a point made by the aborted press', () => {
    const { host, layer } = setup();
    layer.setTool('trendline');
    layer.pointerDown(ptr(100, 100));
    layer.pointerMove(ptr(140, 130));
    layer.pointerCancel();
    expect(layer.getTool()).toBe('trendline');
    expect(layer.isBusy()).toBe(false);
    expect(layer.pointerUp(ptr(140, 130))).toBe(false);

    click(layer, 100, 100);
    layer.pointerDown(ptr(200, 160));
    layer.pointerCancel();
    expect(layer.getTool()).toBe('trendline');
    expect(layer.isBusy()).toBe(true); // the first point from the completed click survives
    expect(host.log).toEqual([]);
    click(layer, 200, 160);
    expect(host.changes[0].drawings[0].points).toEqual([dataAt(100, 100), dataAt(200, 160)]);
  });

  it('does not claim a pointer up whose press it never saw', () => {
    const { layer } = setup();
    layer.setTool('trendline');
    expect(layer.pointerUp(ptr(100, 100))).toBe(false);
  });

  it('consumes presses while armed even without a coordinate space, and ignores them with the cursor tool', () => {
    const host = makeHost(null);
    const layer = createDrawingLayer(host);
    expect(layer.pointerDown(ptr(1, 1))).toBe(false);
    expect(layer.pointerMove(ptr(1, 1))).toBe(false);
    expect(layer.pointerUp(ptr(1, 1))).toBe(false);
    expect(layer.cursorAt(1, 1)).toBeNull();
    expect(layer.keyDown(key('ArrowLeft'))).toBe(false);
    layer.setTool('hline');
    expect(layer.pointerDown(ptr(1, 1))).toBe(true);
    expect(layer.pointerUp(ptr(1, 1))).toBe(false);
    expect(host.changes).toHaveLength(0);
  });
});

describe('magnet', () => {
  it('snaps placed points to the candle value the host reports', () => {
    const { host, layer, space } = setup();
    const candleHigh = dataAt(105, 97);
    space.magnets = [candleHigh];
    layer.setTool('trendline');
    click(layer, 100, 100);
    click(layer, 300, 200);
    expect(host.changes[0].drawings[0].points).toEqual([candleHigh, dataAt(300, 200)]);
  });

  it('asks with a 10 px radius for mouse and pen and 18 px for touch', () => {
    const { layer, space } = setup();
    layer.setTool('hline');
    layer.pointerDown(ptr(100, 100));
    layer.pointerUp(ptr(100, 100));
    expect(new Set(space.snapRadii)).toEqual(new Set([10]));

    space.snapRadii.length = 0;
    layer.setTool('hline');
    layer.pointerDown(ptr(100, 100, { pointerType: 'pen' }));
    layer.pointerUp(ptr(100, 100, { pointerType: 'pen' }));
    expect(new Set(space.snapRadii)).toEqual(new Set([10]));

    space.snapRadii.length = 0;
    layer.setTool('hline');
    layer.pointerDown(ptr(100, 100, { pointerType: 'touch' }));
    layer.pointerUp(ptr(100, 100, { pointerType: 'touch' }));
    expect(new Set(space.snapRadii)).toEqual(new Set([18]));
  });

  it('snaps a touch placement from further away than a mouse placement', () => {
    const target = dataAt(100, 100);
    const mouse = setup();
    mouse.space.magnets = [target];
    mouse.layer.setTool('vline');
    click(mouse.layer, 115, 100);
    expect(mouse.host.changes[0].drawings[0].points[0]).toEqual(dataAt(115, 100));

    const touch = setup();
    touch.space.magnets = [target];
    touch.layer.setTool('vline');
    click(touch.layer, 115, 100, { pointerType: 'touch' });
    expect(touch.host.changes[0].drawings[0].points[0]).toEqual(target);
  });

  it('snaps a dragged handle', () => {
    const { host, layer, space } = setup();
    layer.setDrawings([drawingAt('trendline', [[100, 100], [200, 150]])]);
    const candleLow = dataAt(303, 62);
    space.magnets = [candleLow];
    dragGesture(layer, [200, 150], [300, 60]);
    expect(host.changes[0].drawings[0].points[1]).toEqual(candleLow);
  });
});

describe('shift constraint', () => {
  it.each(['trendline', 'ray'] as const)('makes a %s horizontal while placing the second point', (type) => {
    const { host, layer } = setup();
    layer.setTool(type);
    click(layer, 100, 100);
    click(layer, 200, 160, { shiftKey: true });
    expect(host.changes[0].drawings[0].points).toEqual([dataAt(100, 100), { time: timeAt(200), price: priceAt(100) }]);
  });

  it('applies in the drag flow too', () => {
    const { host, layer } = setup();
    layer.setTool('trendline');
    layer.pointerDown(ptr(100, 100));
    layer.pointerMove(ptr(200, 160, { shiftKey: true }));
    layer.pointerUp(ptr(200, 160, { shiftKey: true }));
    expect(host.changes[0].drawings[0].points[1]).toEqual({ time: timeAt(200), price: priceAt(100) });
  });

  it('does not constrain rectangles or fibs', () => {
    const { host, layer } = setup();
    layer.setTool('rect');
    click(layer, 100, 100);
    click(layer, 200, 160, { shiftKey: true });
    expect(host.changes[0].drawings[0].points[1]).toEqual(dataAt(200, 160));
  });

  it('keeps a dragged end level with the other end', () => {
    const { host, layer } = setup();
    layer.setDrawings([drawingAt('trendline', [[100, 100], [200, 150]])]);
    dragGesture(layer, [200, 150], [300, 60], { shiftKey: true });
    expect(host.changes[0].drawings[0].points).toEqual([dataAt(100, 100), { time: timeAt(300), price: priceAt(100) }]);
  });

  it('overrides the price of a snapped point but keeps its time', () => {
    const { host, layer, space } = setup();
    layer.setTool('trendline');
    click(layer, 100, 100);
    space.magnets = [dataAt(204, 158)];
    click(layer, 200, 160, { shiftKey: true });
    expect(host.changes[0].drawings[0].points[1]).toEqual({ time: timeAt(204), price: priceAt(100) });
  });
});

describe('selection', () => {
  it('selects on press, consumes the gesture and does not report a change for a plain click', () => {
    const { host, layer } = setup();
    const [line] = freeze([drawingAt('trendline', [[100, 100], [300, 100]])]);
    layer.setDrawings([line]);
    expect(layer.pointerDown(ptr(200, 103))).toBe(true);
    expect(layer.getSelected()).toBe(line.id);
    expect(layer.isBusy()).toBe(true);
    expect(layer.pointerUp(ptr(200, 103))).toBe(true);
    expect(layer.isBusy()).toBe(false);
    expect(host.log).toEqual(['select:id']);
    expect(host.changes).toHaveLength(0);
    expect(layer.getDrawings()[0]).toBe(line);
  });

  it('does not call onSelect again when pressing the drawing that is already selected', () => {
    const { host, layer } = setup();
    layer.setDrawings([drawingAt('hline', [[100, 100]])]);
    click(layer, 400, 100);
    click(layer, 500, 100);
    expect(host.selections).toHaveLength(1);
  });

  it('gives the topmost (last) drawing priority where drawings overlap', () => {
    const { layer } = setup();
    const bottom = drawingAt('hline', [[100, 100]]);
    const top = drawingAt('hline', [[100, 102]]);
    layer.setDrawings([bottom, top]);
    layer.pointerDown(ptr(500, 101));
    expect(layer.getSelected()).toBe(top.id);
  });

  it('gives the selected drawing’s handles priority over drawings on top of it', () => {
    const { host, layer } = setup();
    const line = drawingAt('trendline', [[100, 100], [300, 200]]);
    const level = drawingAt('hline', [[600, 100]]);
    layer.setDrawings([line, level]);

    // Nothing selected: the level on top wins at the line's end point.
    layer.pointerDown(ptr(100, 100));
    layer.pointerUp(ptr(100, 100));
    expect(layer.getSelected()).toBe(level.id);

    // With the line selected its handle wins at the same spot and reshapes the line.
    layer.setSelected(line.id);
    dragGesture(layer, [100, 100], [60, 40]);
    expect(layer.getSelected()).toBe(line.id);
    expect(host.changes).toHaveLength(1);
    expect(host.changes[0].id).toBe(line.id);
    expect(host.changes[0].drawings[0].points).toEqual([dataAt(60, 40), dataAt(300, 200)]);
    expect(host.changes[0].drawings[1]).toBe(level);
  });

  it('deselects on empty space and lets the engine have the gesture', () => {
    const { host, layer } = setup();
    layer.setDrawings([drawingAt('hline', [[100, 100]])]);
    click(layer, 400, 100);
    host.log.length = 0;
    expect(layer.pointerDown(ptr(400, 300))).toBe(false);
    expect(layer.getSelected()).toBeNull();
    expect(host.log).toEqual(['select:null']);
    expect(layer.isBusy()).toBe(false);
    expect(layer.pointerMove(ptr(410, 310))).toBe(false);
    expect(layer.pointerUp(ptr(410, 310))).toBe(false);
  });

  it('returns false and stays quiet on empty space with nothing selected', () => {
    const { host, layer } = setup();
    layer.setDrawings([drawingAt('hline', [[100, 100]])]);
    expect(layer.pointerDown(ptr(400, 300))).toBe(false);
    expect(host.log).toEqual([]);
  });

  it('uses a 6 px tolerance for mouse and pen and 16 px for touch', () => {
    const { layer } = setup();
    const level = drawingAt('hline', [[100, 100]]);
    layer.setDrawings([level]);
    expect(layer.pointerDown(ptr(500, 112))).toBe(false);
    expect(layer.pointerDown(ptr(500, 112, { pointerType: 'pen' }))).toBe(false);
    expect(layer.pointerDown(ptr(500, 112, { pointerType: 'touch' }))).toBe(true);
    expect(layer.getSelected()).toBe(level.id);
    layer.pointerUp(ptr(500, 112, { pointerType: 'touch' }));
    expect(layer.pointerDown(ptr(500, 106))).toBe(true);
  });

  it('keeps the selection across setDrawings while the id exists and drops it otherwise, silently', () => {
    const { host, layer } = setup();
    const a = drawingAt('hline', [[100, 100]]);
    const b = drawingAt('vline', [[300, 100]]);
    layer.setDrawings([a, b]);
    layer.setSelected(a.id);
    expect(layer.getSelected()).toBe(a.id);

    layer.setDrawings([b, { ...a, color: '#e5645a' }]);
    expect(layer.getSelected()).toBe(a.id);

    layer.setDrawings([b]);
    expect(layer.getSelected()).toBeNull();
    expect(host.log).toEqual([]);
  });

  it('ignores setSelected for an unknown id', () => {
    const { layer } = setup();
    layer.setDrawings([drawingAt('hline', [[100, 100]])]);
    layer.setSelected('nope');
    expect(layer.getSelected()).toBeNull();
  });

  it('hands out a copy of the list', () => {
    const { layer } = setup();
    const source = [drawingAt('hline', [[100, 100]])];
    layer.setDrawings(source);
    const out = layer.getDrawings();
    expect(out).toEqual(source);
    expect(out).not.toBe(source);
    out.pop();
    expect(layer.getDrawings()).toHaveLength(1);
    source.pop();
    expect(layer.getDrawings()).toHaveLength(1);
  });
});

describe('moving a drawing by its body', () => {
  it('shifts every point by the same time and price delta and reports exactly one update', () => {
    const { host, layer } = setup();
    const [line, other] = freeze([drawingAt('trendline', [[100, 100], [200, 150]]), drawingAt('vline', [[600, 100]])]);
    layer.setDrawings([line, other]);

    expect(layer.pointerDown(ptr(150, 125))).toBe(true);
    expect(layer.pointerMove(ptr(155, 130))).toBe(true);
    expect(layer.pointerMove(ptr(160, 138))).toBe(true);
    expect(layer.pointerMove(ptr(170, 145))).toBe(true);
    expect(host.changes).toHaveLength(0);
    expect(layer.getDrawings()[0]).toBe(line); // nothing is committed mid-drag
    expect(layer.pointerUp(ptr(170, 145))).toBe(true);

    expect(host.changes).toHaveLength(1);
    const change = host.changes[0];
    expect(change).toMatchObject({ kind: 'update', id: line.id });
    expect(change.drawings[0]).not.toBe(line);
    expect(change.drawings[0].points).toEqual([dataAt(120, 120), dataAt(220, 170)]);
    expect(change.drawings[1]).toBe(other);
    expect(line.points).toEqual([dataAt(100, 100), dataAt(200, 150)]);
    expect(layer.getDrawings()).toEqual(change.drawings);
    expect(layer.isBusy()).toBe(false);
    expect(host.log).toEqual(['select:id', 'change:update']);
  });

  it.each([
    ['ray', [[100, 100], [200, 150]], [150, 125]],
    ['rect', [[100, 100], [200, 150]], [150, 125]],
    ['fib', [[100, 100], [200, 150]], [150, 125]],
    ['hline', [[100, 100]], [400, 100]],
    ['vline', [[100, 100]], [100, 300]],
  ] as [DrawingType, [number, number][], [number, number]][])('moves a %s', (type, pixels, grab) => {
    const { host, layer } = setup();
    layer.setDrawings(freeze([drawingAt(type, pixels)]));
    dragGesture(layer, grab, [grab[0] + 30, grab[1] + 40]);
    expect(host.changes).toHaveLength(1);
    expect(host.changes[0].drawings[0].points).toEqual(pixels.map(([x, y]) => dataAt(x + 30, y + 40)));
  });

  it('does not report a change when the pointer returns to where it started', () => {
    const { host, layer } = setup();
    layer.setDrawings([drawingAt('trendline', [[100, 100], [200, 150]])]);
    layer.pointerDown(ptr(150, 125));
    layer.pointerMove(ptr(190, 160));
    layer.pointerMove(ptr(150, 125));
    layer.pointerUp(ptr(150, 125));
    expect(host.changes).toHaveLength(0);
  });

  it('ignores jitter below the drag threshold', () => {
    const { host, layer } = setup();
    layer.setDrawings([drawingAt('trendline', [[100, 100], [200, 150]])]);
    layer.pointerDown(ptr(150, 125));
    layer.pointerMove(ptr(152, 126));
    layer.pointerUp(ptr(152, 126));
    expect(host.changes).toHaveLength(0);
  });
});

describe('reshaping with handles', () => {
  it('moves only the grabbed end of a trendline', () => {
    const { host, layer } = setup();
    layer.setDrawings(freeze([drawingAt('trendline', [[100, 100], [200, 150]])]));
    dragGesture(layer, [200, 150], [300, 60]);
    expect(host.changes).toHaveLength(1);
    expect(host.changes[0].drawings[0].points).toEqual([dataAt(100, 100), dataAt(300, 60)]);
  });

  it('moves either anchor of a fib', () => {
    const { host, layer } = setup();
    layer.setDrawings(freeze([drawingAt('fib', [[100, 300], [200, 100]])]));
    dragGesture(layer, [100, 300], [80, 340]);
    expect(host.changes[0].drawings[0].points).toEqual([dataAt(80, 340), dataAt(200, 100)]);
    dragGesture(layer, [200, 100], [260, 60]);
    expect(host.changes[1].drawings[0].points).toEqual([dataAt(80, 340), dataAt(260, 60)]);
  });

  it('moves a horizontal level vertically only', () => {
    const { host, layer } = setup();
    layer.setDrawings(freeze([drawingAt('hline', [[100, 100]])]));
    dragGesture(layer, [100, 100], [170, 180]);
    expect(host.changes[0].drawings[0].points).toEqual([{ time: timeAt(100), price: priceAt(180) }]);
  });

  it('moves a vertical line horizontally only', () => {
    const { host, layer } = setup();
    layer.setDrawings(freeze([drawingAt('vline', [[100, 100]])]));
    dragGesture(layer, [100, 100], [170, 180]);
    expect(host.changes[0].drawings[0].points).toEqual([{ time: timeAt(170), price: priceAt(100) }]);
  });

  it('resizes a rectangle from each of its four corners', () => {
    const corners: [number, number][] = [
      [100, 100],
      [300, 100],
      [300, 200],
      [100, 200],
    ];
    const expected: [number, number][][] = [
      [[60, 70], [300, 200]],
      [[100, 70], [60, 200]],
      [[100, 100], [60, 70]],
      [[60, 100], [300, 70]],
    ];
    corners.forEach((corner, i) => {
      const { host, layer } = setup();
      layer.setDrawings(freeze([drawingAt('rect', [[100, 100], [300, 200]])]));
      dragGesture(layer, corner, [60, 70]);
      expect(host.changes).toHaveLength(1);
      expect(host.changes[0].drawings[0].points).toEqual(expected[i].map(([x, y]) => dataAt(x, y)));
    });
  });
});

describe('locked drawings', () => {
  function lockedRig(): Rig & { line: Drawing } {
    const rig = setup();
    const [line] = freeze([drawingAt('trendline', [[100, 100], [200, 150]], { locked: true })]);
    rig.layer.setDrawings([line]);
    return { ...rig, line };
  }

  it('can be selected but not moved or reshaped', () => {
    const { host, layer, line } = lockedRig();
    dragGesture(layer, [150, 125], [200, 200]);
    dragGesture(layer, [200, 150], [300, 60]);
    expect(layer.getSelected()).toBe(line.id);
    expect(host.changes).toHaveLength(0);
    expect(layer.getDrawings()[0]).toBe(line);
  });

  it('shows a pointer cursor, and not-allowed only while a drag is attempted', () => {
    const { layer } = lockedRig();
    expect(layer.cursorAt(150, 125)).toBe('pointer');
    expect(layer.cursorAt(100, 100)).toBe('pointer');
    layer.pointerDown(ptr(150, 125));
    expect(layer.cursorAt(150, 125)).toBe('pointer');
    layer.pointerMove(ptr(180, 150));
    expect(layer.cursorAt(180, 150)).toBe('not-allowed');
    layer.pointerUp(ptr(180, 150));
    expect(layer.cursorAt(150, 125)).toBe('pointer');
  });

  it('cannot be nudged but can be deleted', () => {
    const { host, layer, line } = lockedRig();
    layer.setSelected(line.id);
    expect(layer.keyDown(key('ArrowRight'))).toBe(false);
    expect(layer.keyDown(key('ArrowUp'))).toBe(false);
    expect(host.changes).toHaveLength(0);
    expect(layer.keyDown(key('Delete'))).toBe(true);
    expect(layer.getDrawings()).toEqual([]);
  });
});

describe('pointerCancel', () => {
  it('reverts an in-progress drag without reporting anything', () => {
    const { host, layer } = setup();
    const [line] = freeze([drawingAt('trendline', [[100, 100], [200, 150]])]);
    layer.setDrawings([line]);
    layer.pointerDown(ptr(150, 125));
    layer.pointerMove(ptr(250, 225));
    expect(layer.isBusy()).toBe(true);
    layer.pointerCancel();
    expect(layer.isBusy()).toBe(false);
    expect(layer.getDrawings()[0]).toBe(line);
    expect(host.changes).toHaveLength(0);
    expect(layer.pointerUp(ptr(250, 225))).toBe(false);
    expect(host.changes).toHaveLength(0);
    expect(layer.getSelected()).toBe(line.id);
  });

  it('is harmless when nothing is in progress', () => {
    const { host, layer } = setup();
    expect(() => layer.pointerCancel()).not.toThrow();
    expect(host.log).toEqual([]);
  });
});

describe('keyboard', () => {
  function selectedRig(type: DrawingType = 'trendline', space: FakeCoords = makeCoords({ barStep: BAR_MS })): Rig & { drawing: Drawing; other: Drawing } {
    const rig = setup(space);
    const pixels: [number, number][] = type === 'hline' || type === 'vline' ? [[100, 100]] : [[100, 100], [200, 150]];
    const [drawing, other] = freeze([drawingAt(type, pixels), drawingAt('vline', [[700, 50]])]);
    rig.layer.setDrawings([drawing, other]);
    rig.layer.setSelected(drawing.id);
    return { ...rig, drawing, other };
  }

  it.each(['Delete', 'Backspace'])('%s removes the selected drawing', (name) => {
    const { host, layer, drawing, other } = selectedRig();
    expect(layer.keyDown(key(name))).toBe(true);
    expect(host.changes).toHaveLength(1);
    expect(host.changes[0]).toMatchObject({ kind: 'remove', id: drawing.id });
    expect(host.changes[0].drawings).toEqual([other]);
    expect(host.changes[0].drawings[0]).toBe(other);
    expect(host.log).toEqual(['change:remove', 'select:null']);
    expect(layer.getSelected()).toBeNull();
    expect(layer.getDrawings()).toEqual([other]);
  });

  it('Delete does nothing without a selection or with a command modifier', () => {
    const { host, layer, drawing } = selectedRig();
    expect(layer.keyDown(key('Backspace', { metaKey: true }))).toBe(false);
    expect(layer.keyDown(key('Delete', { ctrlKey: true }))).toBe(false);
    layer.setSelected(null);
    expect(layer.keyDown(key('Delete'))).toBe(false);
    expect(host.changes).toHaveLength(0);
    expect(layer.getDrawings()[0]).toBe(drawing);
  });

  it('Escape deselects, then is no longer consumed', () => {
    const { host, layer } = selectedRig();
    expect(layer.keyDown(key('Escape'))).toBe(true);
    expect(layer.getSelected()).toBeNull();
    expect(host.log).toEqual(['select:null']);
    expect(layer.keyDown(key('Escape'))).toBe(false);
  });

  it('Escape reverts a drag in progress before it deselects', () => {
    const { host, layer, drawing } = selectedRig();
    layer.pointerDown(ptr(150, 125));
    layer.pointerMove(ptr(250, 225));
    expect(layer.keyDown(key('Escape'))).toBe(true);
    expect(layer.isBusy()).toBe(false);
    expect(layer.getSelected()).toBe(drawing.id);
    expect(layer.pointerUp(ptr(250, 225))).toBe(false);
    expect(host.changes).toHaveLength(0);
  });

  it('arrow keys nudge by one bar or one tick, and ten with Shift', () => {
    const { host, layer, drawing, other } = selectedRig();
    expect(layer.keyDown(key('ArrowRight'))).toBe(true);
    expect(layer.getDrawings()[0].points).toEqual([dataAt(110, 100), dataAt(210, 150)]);
    expect(layer.keyDown(key('ArrowLeft', { shiftKey: true }))).toBe(true);
    expect(layer.getDrawings()[0].points).toEqual([dataAt(10, 100), dataAt(110, 150)]);
    expect(layer.keyDown(key('ArrowUp'))).toBe(true);
    expect(layer.getDrawings()[0].points.map((p) => p.price)).toEqual([175.01, 162.51]);
    expect(layer.keyDown(key('ArrowDown', { shiftKey: true }))).toBe(true);
    expect(layer.getDrawings()[0].points.map((p) => p.price)).toEqual([174.91, 162.41]);

    expect(host.changes).toHaveLength(4);
    expect(host.changes.every((c) => c.kind === 'update' && c.id === drawing.id)).toBe(true);
    expect(host.changes[3].drawings[1]).toBe(other);
    expect(drawing.points).toEqual([dataAt(100, 100), dataAt(200, 150)]);
    expect(layer.getSelected()).toBe(drawing.id);
  });

  it('nudges by a fixed pixel step when the host gives no bar step', () => {
    const { layer } = selectedRig('vline', makeCoords());
    expect(layer.keyDown(key('ArrowRight'))).toBe(true);
    expect(layer.getDrawings()[0].points[0].time).toBe(Math.round(timeAt(100 + FALLBACK_NUDGE_PX)));
  });

  it('leaves arrows that cannot move the drawing to the engine', () => {
    const level = selectedRig('hline');
    expect(level.layer.keyDown(key('ArrowLeft'))).toBe(false);
    expect(level.layer.keyDown(key('ArrowUp'))).toBe(true);
    expect(level.layer.getDrawings()[0].points[0].price).toBe(175.01);
    const column = selectedRig('vline');
    expect(column.layer.keyDown(key('ArrowUp'))).toBe(false);
    expect(column.layer.keyDown(key('ArrowRight'))).toBe(true);
    expect(column.host.changes).toHaveLength(1);
  });

  it('does not consume arrows without a selection, with modifiers, or while a tool is armed', () => {
    const { host, layer, drawing } = selectedRig();
    expect(layer.keyDown(key('ArrowRight', { ctrlKey: true }))).toBe(false);
    expect(layer.keyDown(key('ArrowRight', { altKey: true }))).toBe(false);
    expect(layer.keyDown(key('ArrowRight', { metaKey: true }))).toBe(false);
    layer.setTool('hline');
    expect(layer.keyDown(key('ArrowRight'))).toBe(false);
    layer.setTool('cursor');
    layer.setSelected(null);
    expect(layer.keyDown(key('ArrowRight'))).toBe(false);
    expect(layer.keyDown(key('a'))).toBe(false);
    expect(host.changes).toHaveLength(0);
    expect(layer.getDrawings()[0]).toBe(drawing);
  });
});

describe('cursorAt', () => {
  it('is a crosshair while any tool is armed', () => {
    const { layer } = setup();
    layer.setDrawings([drawingAt('hline', [[100, 100]])]);
    layer.setTool('rect');
    expect(layer.cursorAt(400, 100)).toBe('crosshair');
    expect(layer.cursorAt(400, 300)).toBe('crosshair');
  });

  it('describes what is under the pointer with the cursor tool', () => {
    const { layer } = setup();
    layer.setDrawings([
      drawingAt('trendline', [[100, 100], [200, 150]]),
      drawingAt('hline', [[500, 300]]),
      drawingAt('vline', [[700, 200]]),
      drawingAt('rect', [[300, 20], [400, 60]]),
    ]);
    expect(layer.cursorAt(150, 125)).toBe('move');
    expect(layer.cursorAt(100, 100)).toBe('grab');
    expect(layer.cursorAt(200, 150)).toBe('grab');
    expect(layer.cursorAt(300, 300)).toBe('move');
    expect(layer.cursorAt(500, 300)).toBe('ns-resize');
    expect(layer.cursorAt(700, 50)).toBe('move');
    expect(layer.cursorAt(700, 200)).toBe('ew-resize');
    expect(layer.cursorAt(350, 40)).toBe('move');
    expect(layer.cursorAt(400, 60)).toBe('grab');
    expect(layer.cursorAt(50, 250)).toBeNull();
  });

  it('reflects the gesture while dragging', () => {
    const { layer } = setup();
    layer.setDrawings([drawingAt('trendline', [[100, 100], [200, 150]]), drawingAt('hline', [[500, 300]])]);
    layer.pointerDown(ptr(200, 150));
    expect(layer.cursorAt(50, 250)).toBe('grabbing');
    layer.pointerUp(ptr(200, 150));
    layer.pointerDown(ptr(150, 125));
    expect(layer.cursorAt(50, 250)).toBe('move');
    layer.pointerUp(ptr(150, 125));
    layer.pointerDown(ptr(500, 300));
    expect(layer.cursorAt(50, 250)).toBe('ns-resize');
    layer.pointerUp(ptr(500, 300));
  });
});

describe('hover and repaint requests', () => {
  it('tracks the hovered drawing without consuming the move', () => {
    const { host, layer } = setup();
    layer.setDrawings([drawingAt('hline', [[100, 100]])]);
    const before = host.renders;
    expect(layer.pointerMove(ptr(400, 300))).toBe(false);
    expect(host.renders).toBe(before);
    expect(layer.pointerMove(ptr(400, 101))).toBe(false);
    expect(host.renders).toBe(before + 1);
    expect(layer.pointerMove(ptr(410, 101))).toBe(false);
    expect(host.renders).toBe(before + 1);
    expect(layer.pointerMove(ptr(410, 300))).toBe(false);
    expect(host.renders).toBe(before + 2);
    expect(host.log).toEqual([]);
  });

  it('asks for a repaint when its state changes', () => {
    const { host, layer } = setup();
    let seen = host.renders;
    const repainted = (): boolean => {
      const yes = host.renders > seen;
      seen = host.renders;
      return yes;
    };
    layer.setDrawings([drawingAt('hline', [[100, 100]])]);
    expect(repainted()).toBe(true);
    layer.setTool('trendline');
    expect(repainted()).toBe(true);
    layer.pointerMove(ptr(10, 10));
    expect(repainted()).toBe(true);
    layer.setTool('cursor');
    expect(repainted()).toBe(true);
    layer.pointerDown(ptr(400, 100));
    expect(repainted()).toBe(true);
    layer.pointerMove(ptr(400, 150));
    expect(repainted()).toBe(true);
    layer.pointerUp(ptr(400, 150));
    expect(repainted()).toBe(true);
    layer.keyDown(key('Delete'));
    expect(repainted()).toBe(true);
  });
});

describe('gesture accounting', () => {
  it('calls onChange exactly once per completed gesture', () => {
    const { host, layer } = setup(makeCoords({ barStep: BAR_MS }));
    layer.setTool('trendline');
    click(layer, 100, 100);
    for (let x = 110; x <= 200; x += 10) layer.pointerMove(ptr(x, 100 + (x - 100) / 2));
    click(layer, 200, 150);
    expect(host.changes.map((c) => c.kind)).toEqual(['add']);

    layer.pointerDown(ptr(150, 125));
    for (let i = 1; i <= 20; i++) layer.pointerMove(ptr(150 + i * 3, 125 + i * 2));
    layer.pointerUp(ptr(210, 165));
    expect(host.changes.map((c) => c.kind)).toEqual(['add', 'update']);

    layer.keyDown(key('ArrowRight'));
    expect(host.changes.map((c) => c.kind)).toEqual(['add', 'update', 'update']);

    layer.keyDown(key('Delete'));
    expect(host.changes.map((c) => c.kind)).toEqual(['add', 'update', 'update', 'remove']);
    expect(host.changes.every((c, i, all) => i === 0 || c.drawings !== all[i - 1].drawings)).toBe(true);
  });
});

describe('eraser', () => {
  it('removes an unlocked drawing on press, keeps a locked one, and lets misses through', () => {
    const { host, layer } = setup();
    const free = drawingAt('hline', [[100, 100]]);
    const locked = drawingAt('hline', [[100, 200]], { locked: true });
    layer.setDrawings([free, locked]);
    layer.setEraser(true);

    expect(click(layer, 300, 100)[0]).toBe(true);
    expect(host.changes.at(-1)).toMatchObject({ kind: 'remove', id: free.id });
    expect(layer.getDrawings().map((d) => d.id)).toEqual([locked.id]);

    expect(click(layer, 300, 200)[0]).toBe(true);
    expect(layer.getDrawings()).toHaveLength(1);
    expect(layer.cursorAt(300, 200)).toBe('not-allowed');

    // Empty space: not consumed, so the engine still pans.
    expect(click(layer, 300, 320)[0]).toBe(false);

    layer.setEraser(false);
    click(layer, 300, 200);
    expect(layer.getSelected()).toBe(locked.id);
  });
});

describe('catalogue tools', () => {
  it('places a three-point tool with three clicks and stores all three points', () => {
    const { host, layer } = setup();
    layer.setTool('pitchfork');
    click(layer, 100, 200);
    expect(layer.isBusy()).toBe(true);
    click(layer, 200, 100);
    expect(host.changes).toHaveLength(0);
    click(layer, 220, 260);
    expect(host.changes.at(-1)?.kind).toBe('add');
    expect(layer.getDrawings()[0].points).toHaveLength(3);
    expect(layer.getTool()).toBe('cursor');
  });

  it('finishes an open path by clicking its last point again, or with Escape', () => {
    const { host, layer } = setup();
    layer.setTool('polyline');
    click(layer, 100, 100);
    click(layer, 200, 150);
    click(layer, 300, 120);
    click(layer, 300, 120);
    expect(layer.getDrawings()[0].points).toHaveLength(3);

    layer.setTool('path');
    click(layer, 100, 300);
    click(layer, 160, 260);
    expect(layer.keyDown(key('Escape'))).toBe(true);
    expect(host.changes.at(-1)?.kind).toBe('add');
    expect(layer.getDrawings()[1].points).toHaveLength(2);
  });

  it('records a freehand stroke while the pointer is held', () => {
    const { layer } = setup();
    layer.setTool('brush');
    layer.pointerDown(ptr(100, 100));
    for (let x = 110; x <= 200; x += 10) layer.pointerMove(ptr(x, 100 + (x % 30)));
    layer.pointerUp(ptr(200, 120));
    const [stroke] = layer.getDrawings();
    expect(stroke.type).toBe('brush');
    expect(stroke.points.length).toBeGreaterThan(5);
  });

  it('places a position with one click and fills in a target and a stop', () => {
    const { layer } = setup();
    layer.setTool('longPosition');
    click(layer, 200, 200);
    const [position] = layer.getDrawings();
    expect(position.points).toHaveLength(3);
    const [entry, target, stop] = position.points;
    expect(target.price).toBeGreaterThan(entry.price);
    expect(stop.price).toBeLessThan(entry.price);
    expect(target.time).toBeGreaterThan(entry.time);
  });

  it('gives text tools their default text and moves any handle of a catalogue tool', () => {
    const { layer, space } = setup();
    layer.setTool('callout');
    click(layer, 100, 100);
    click(layer, 200, 60);
    const [callout] = layer.getDrawings();
    expect(callout.text).toBe('Callout');
    layer.setSelected(callout.id);
    dragGesture(layer, [200, 60], [260, 40]);
    const moved = layer.getDrawings()[0];
    expect(space.timeToX(moved.points[1].time)).toBeCloseTo(260, 0);
    expect(moved.points[0]).toEqual(callout.points[0]);
  });
});

describe('view tools', () => {
  it('shows a measurement without storing a drawing, until the next press', () => {
    const { host, layer } = setup(makeCoords({ barStep: BAR_MS }));
    layer.setTool('measure');
    click(layer, 100, 200);
    expect(layer.isBusy()).toBe(true);
    click(layer, 300, 120);
    expect(layer.getTool()).toBe('cursor');
    expect(layer.isBusy()).toBe(false);
    expect(host.toolDone).toBe(1);
    expect(host.changes).toHaveLength(0);
    expect(layer.getDrawings()).toHaveLength(0);

    const shown = makeCtx();
    layer.render(shown.ctx);
    const labels = shown.calls.filter((c) => c.name === 'fillText').map((c) => String(c.args[0]));
    expect(labels.some((text) => text.includes('20 bars'))).toBe(true);
    expect(labels.some((text) => text.startsWith('+20.00'))).toBe(true);

    // The press that clears it is not consumed: the chart can still pan with it.
    expect(layer.pointerDown(ptr(500, 300))).toBe(false);
    const cleared = makeCtx();
    layer.render(cleared.ctx);
    expect(cleared.count('fillText')).toBe(0);
    expect(host.changes).toHaveLength(0);
  });

  it('says when a measurement is shown and takes it away when asked', () => {
    const { host, layer } = setup();
    expect(layer.hasMeasurement()).toBe(false);
    layer.clearMeasurement();
    layer.setTool('measure');
    click(layer, 100, 200);
    expect(layer.hasMeasurement()).toBe(false);
    click(layer, 300, 120);
    expect(layer.hasMeasurement()).toBe(true);

    const renders = host.renders;
    layer.clearMeasurement();
    expect(layer.hasMeasurement()).toBe(false);
    expect(host.renders).toBeGreaterThan(renders);
    const cleared = makeCtx();
    layer.render(cleared.ctx);
    expect(cleared.count('fillText')).toBe(0);
    expect(host.changes).toHaveLength(0);
  });

  it('clears a measurement with Escape or when another tool is armed', () => {
    const { layer } = setup();
    layer.setTool('measure');
    click(layer, 100, 200);
    click(layer, 300, 120);
    expect(layer.keyDown(key('Escape'))).toBe(true);
    const afterEscape = makeCtx();
    layer.render(afterEscape.ctx);
    expect(afterEscape.count('fillText')).toBe(0);
    expect(layer.keyDown(key('Escape'))).toBe(false);

    layer.setTool('measure');
    click(layer, 100, 200);
    click(layer, 300, 120);
    layer.setTool('trendline');
    const afterTool = makeCtx();
    layer.render(afterTool.ctx);
    expect(afterTool.count('fillText')).toBe(0);
  });

  it('hands the zoom range to the host, oldest time first, and stores nothing', () => {
    const { host, layer } = setup();
    const ranges: [number, number][] = [];
    host.onZoomRange = (from, to) => ranges.push([from, to]);
    layer.setTool('zoomArea');
    click(layer, 400, 200);
    click(layer, 400, 60); // same bar: not a range yet
    expect(ranges).toHaveLength(0);
    expect(layer.getTool()).toBe('zoomArea');
    click(layer, 150, 90);
    expect(ranges).toEqual([[timeAt(150), timeAt(400)]]);
    expect(layer.getTool()).toBe('cursor');
    expect(host.toolDone).toBe(1);
    expect(host.changes).toHaveLength(0);
  });
});

describe('stay in drawing mode', () => {
  it('keeps the tool armed after each drawing and still leaves on Escape', () => {
    const { host, layer } = setup();
    layer.setKeepTool(true);
    layer.setTool('trendline');
    click(layer, 100, 200);
    click(layer, 200, 150);
    expect(host.changes.at(-1)?.kind).toBe('add');
    expect(layer.getTool()).toBe('trendline');
    expect(host.toolDone).toBe(0);
    expect(layer.isBusy()).toBe(false);

    click(layer, 300, 200);
    click(layer, 400, 150);
    expect(layer.getDrawings()).toHaveLength(2);
    expect(layer.getSelected()).toBe(layer.getDrawings()[1].id);

    expect(layer.keyDown(key('Escape'))).toBe(true);
    expect(layer.getTool()).toBe('cursor');
    expect(host.toolDone).toBe(1);
  });

  it('never keeps a view tool armed', () => {
    const { host, layer } = setup();
    layer.setKeepTool(true);
    layer.setTool('measure');
    click(layer, 100, 200);
    click(layer, 300, 120);
    expect(layer.getTool()).toBe('cursor');
    expect(host.toolDone).toBe(1);
  });
});

describe('lock all drawings', () => {
  it('lets drawings be selected and deleted but not moved, nudged or erased', () => {
    const { host, layer } = setup();
    const line = drawingAt('trendline', [
      [100, 200],
      [300, 100],
    ]);
    layer.setDrawings([line]);
    layer.setLockAll(true);

    dragGesture(layer, [200, 150], [260, 220]);
    expect(layer.getSelected()).toBe(line.id);
    expect(layer.getDrawings()[0]).toBe(line);
    expect(host.changes).toHaveLength(0);
    expect(layer.cursorAt(200, 150)).toBe('pointer');
    expect(layer.keyDown(key('ArrowUp'))).toBe(false);

    layer.setEraser(true);
    click(layer, 200, 150);
    expect(layer.getDrawings()).toHaveLength(1);
    layer.setEraser(false);

    layer.setLockAll(false);
    dragGesture(layer, [200, 150], [260, 220]);
    expect(host.changes.at(-1)?.kind).toBe('update');

    layer.setLockAll(true);
    expect(layer.keyDown(key('Delete'))).toBe(true);
    expect(layer.getDrawings()).toHaveLength(0);
  });
});

describe('new catalogue tools', () => {
  /** Twenty bars, ten px apart from x = 100, rising a little each bar. */
  function barsSpace(): FakeCoords {
    const list = Array.from({ length: 20 }, (_, i) => {
      const close = 150 + i;
      return { time: timeAt(100 + i * 10), open: close - 1, high: close + 2, low: close - 3, close, volume: 1000 + i };
    });
    return makeCoords({ bars: (from, to) => list.filter((bar) => bar.time >= from && bar.time <= to) });
  }

  it('places a cross line with one click', () => {
    const { layer } = setup();
    layer.setTool('crossLine');
    click(layer, 220, 140);
    const [cross] = layer.getDrawings();
    expect(cross.type).toBe('crossLine');
    expect(cross.points).toEqual([dataAt(220, 140)]);
  });

  it('copies the bars between two picked times into a bars pattern', () => {
    const { host, layer } = setup(barsSpace());
    layer.setTool('barsPattern');
    click(layer, 140, 300);
    click(layer, 190, 40);
    const [pattern] = layer.getDrawings();
    expect(pattern.type).toBe('barsPattern');
    // Bars at x = 140..190: closes 154..159, so lows from 151 and highs to 161.
    expect(pattern.points).toEqual([
      { time: timeAt(140), price: 151 },
      { time: timeAt(190), price: 161 },
    ]);
    expect(pattern.bars).toHaveLength(6 * 4);
    expect(pattern.bars?.slice(0, 4)).toEqual([0.2, 0.5, 0, 0.3]);
    expect(Math.max(...(pattern.bars ?? []))).toBe(1);
    expect(host.changes.at(-1)?.kind).toBe('add');
  });

  it('keeps waiting when a bars pattern is drawn where there are no bars', () => {
    const { host, layer } = setup(barsSpace());
    layer.setTool('barsPattern');
    click(layer, 500, 100);
    click(layer, 600, 100);
    expect(layer.getDrawings()).toHaveLength(0);
    expect(layer.getTool()).toBe('barsPattern');
    expect(host.changes).toHaveLength(0);
  });

  it('stretches and flips a bars pattern by its handles without losing its bars', () => {
    const { layer } = setup(barsSpace());
    layer.setTool('barsPattern');
    click(layer, 140, 300);
    click(layer, 190, 40);
    const before = layer.getDrawings()[0];
    const [, corner] = before.points;
    const from: [number, number] = [190, (200 - corner.price) * 4];
    dragGesture(layer, from, [260, 300]);
    const after = layer.getDrawings()[0];
    expect(after.bars).toEqual(before.bars);
    expect(after.points[0]).toEqual(before.points[0]);
    expect(after.points[1]).toEqual(dataAt(260, 300));
  });

  it('finishes a ghost feed like any open path', () => {
    const { layer } = setup();
    layer.setTool('ghostFeed');
    click(layer, 100, 200);
    click(layer, 200, 120);
    click(layer, 300, 180);
    expect(layer.keyDown(key('Escape'))).toBe(true);
    const [feed] = layer.getDrawings();
    expect(feed.type).toBe('ghostFeed');
    expect(feed.points).toHaveLength(3);
  });

  it('gives a table, a pin, an idea and a post their starting text', () => {
    const { layer } = setup();
    for (const type of ['table', 'pin', 'idea', 'post'] as const) {
      layer.setTool(type);
      click(layer, 200, 200);
    }
    const [table, pin, idea, post] = layer.getDrawings();
    expect(table.text).toBe('Level\tPrice\nEntry\t\nStop\t\nTarget\t');
    expect(pin.text).toBe('');
    expect(idea.text?.split('\n')[0]).toBe('Idea');
    expect(post.text).toBe('');
    expect(post.link).toBeUndefined();
  });
});
