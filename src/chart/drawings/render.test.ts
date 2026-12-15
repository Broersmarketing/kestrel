import { createDrawingLayer } from './layer';
import { RECT_FILL_ALPHA, crisp, dashPattern, fibLabel, renderDrawing, renderHandles } from './render';
import { TEST_THEME, drawingAt, makeCoords, makeCtx, makeHost, ptr } from './test-utils';
import type { Drawing, DrawingType } from './types';
import { DRAWING_TOOL_META, DRAWING_TYPES, requiredPoints } from './types';

const fmt = (p: number): string => p.toFixed(2);

const SPOTS: [number, number][] = [
  [100, 100],
  [300, 220],
  [200, 60],
  [380, 180],
  [260, 280],
  [450, 90],
  [500, 240],
];

/** A drawing of `type` with as many points as it needs (one-point tools at (150, 120)). */
function fixture(type: DrawingType, extra: Partial<Drawing> = {}): Drawing {
  const meta = DRAWING_TOOL_META[type];
  const count = meta.freehand ? 5 : meta.open ? 3 : requiredPoints(type);
  const pixels: [number, number][] = count === 1 ? [[150, 120]] : SPOTS.slice(0, count);
  return drawingAt(type, pixels, extra);
}

describe('dashPattern', () => {
  it('is empty for solid lines', () => {
    expect(dashPattern('solid', 3)).toEqual([]);
  });

  it('scales dashes and dots with the line width', () => {
    expect(dashPattern('dashed', 1)).toEqual([6, 4]);
    expect(dashPattern('dashed', 3)).toEqual([18, 12]);
    expect(dashPattern('dotted', 2)).toEqual([3, 6]);
  });

  it('clamps unusable widths', () => {
    expect(dashPattern('dashed', 0)).toEqual([6, 4]);
    expect(dashPattern('dashed', 99)).toEqual([24, 16]);
  });
});

describe('crisp', () => {
  it('puts odd widths on half pixels and even widths on whole pixels', () => {
    expect(crisp(10.2, 1)).toBe(10.5);
    expect(crisp(10.9, 3)).toBe(10.5);
    expect(crisp(10.2, 2)).toBe(10);
    expect(crisp(10.6, 4)).toBe(11);
  });
});

describe('fibLabel', () => {
  it('joins the ratio and the formatted price with two spaces', () => {
    expect(fibLabel(1)).toBe('100.00%');
    expect(fibLabel(0.5)).toBe('50.00%');
    expect(fibLabel(0)).toBe('0.00%');
  });
});

describe('renderDrawing', () => {
  const coords = makeCoords();
  const states = [
    { name: 'normal', state: {} },
    { name: 'selected', state: { selected: true } },
    { name: 'hovered', state: { hovered: true } },
  ];

  for (const type of DRAWING_TYPES) {
    for (const { name, state } of states) {
      it(`paints a ${name} ${type} without throwing and with balanced save/restore`, () => {
        const fake = makeCtx();
        expect(() => renderDrawing(fake.ctx, fixture(type), coords, TEST_THEME, fmt, state)).not.toThrow();
        expect(fake.count('stroke') + fake.count('fill') + fake.count('fillText')).toBeGreaterThan(0);
        expect(fake.count('save')).toBeGreaterThan(0);
        expect(fake.count('save')).toBe(fake.count('restore'));
        expect(fake.depth()).toBe(0);
        expect(fake.underflowed()).toBe(false);
      });
    }

    it(`paints a dashed, locked ${type}`, () => {
      const fake = makeCtx();
      renderDrawing(fake.ctx, fixture(type, { lineStyle: 'dashed', lineWidth: 2, locked: true }), coords, TEST_THEME, fmt);
      expect(fake.calls.some((c) => c.name === 'setLineDash' && JSON.stringify(c.args[0]) === '[12,8]')).toBe(true);
      expect(fake.depth()).toBe(0);
    });
  }

  it('uses the drawing colour and a thicker stroke when selected', () => {
    const normal = makeCtx();
    renderDrawing(normal.ctx, fixture('trendline', { color: '#e08a1e', lineWidth: 2 }), coords, TEST_THEME, fmt);
    expect(normal.assigned('strokeStyle')).toContain('#e08a1e');
    expect(normal.assigned('lineWidth')).toEqual([2]);
    const selected = makeCtx();
    renderDrawing(selected.ctx, fixture('trendline', { lineWidth: 2 }), coords, TEST_THEME, fmt, { selected: true });
    expect(selected.assigned('lineWidth')).toEqual([3]);
  });

  it('adds a halo when hovered but not when also selected', () => {
    const hovered = makeCtx();
    renderDrawing(hovered.ctx, fixture('trendline'), coords, TEST_THEME, fmt, { hovered: true });
    expect(hovered.count('stroke')).toBe(2);
    const both = makeCtx();
    renderDrawing(both.ctx, fixture('trendline'), coords, TEST_THEME, fmt, { hovered: true, selected: true });
    expect(both.count('stroke')).toBe(1);
  });

  it('aligns a 1px horizontal level to the half pixel and labels it with its price at the right end', () => {
    const fake = makeCtx();
    renderDrawing(fake.ctx, fixture('hline', { lineWidth: 1 }), coords, TEST_THEME, fmt);
    expect(fake.calls.find((c) => c.name === 'moveTo')?.args).toEqual([0, 120.5]);
    expect(fake.calls.find((c) => c.name === 'lineTo')?.args).toEqual([800, 120.5]);
    const text = fake.calls.find((c) => c.name === 'fillText');
    expect(text?.args[0]).toBe('170.00');
    expect(text?.args[1]).toBe(794);
    expect(fake.assigned('textAlign')).toContain('right');
    expect(fake.assigned('font')).toContain(TEST_THEME.font);
    expect(fake.assigned('fillStyle')).toContain(TEST_THEME.text);
  });

  it('moves the level label below the line at the very top of the plot', () => {
    const fake = makeCtx();
    renderDrawing(fake.ctx, drawingAt('hline', [[150, 3]]), coords, TEST_THEME, fmt);
    const text = fake.calls.find((c) => c.name === 'fillText');
    expect(Number(text?.args[2])).toBeGreaterThan(3);
  });

  it('writes the text of a level above its line, at the left end, in its own colour', () => {
    const fake = makeCtx();
    renderDrawing(fake.ctx, fixture('hline', { lineWidth: 1, text: 'Support', textColor: '#00ff00' }), coords, TEST_THEME, fmt);
    const texts = fake.calls.filter((c) => c.name === 'fillText');
    const label = texts.find((c) => c.args[0] === 'Support');
    expect(label?.args[1]).toBe(6);
    expect(Number(label?.args[2])).toBeLessThan(120);
    expect(fake.assigned('fillStyle')).toContain('#00ff00');
    expect(texts.find((c) => c.args[0] === '170.00')?.args[1]).toBe(794);
  });

  it('puts the text of a level in the middle or at the right end, and the price below it when they would meet', () => {
    const middle = makeCtx();
    renderDrawing(middle.ctx, fixture('hline', { text: 'Mid', textAlign: 'center' }), coords, TEST_THEME, fmt);
    expect(middle.calls.find((c) => c.name === 'fillText' && c.args[0] === 'Mid')?.args[1]).toBe(400);
    expect(middle.assigned('textAlign')).toContain('center');

    const right = makeCtx();
    renderDrawing(right.ctx, fixture('hline', { text: 'Right', textAlign: 'right' }), coords, TEST_THEME, fmt);
    const text = right.calls.find((c) => c.name === 'fillText' && c.args[0] === 'Right');
    const price = right.calls.find((c) => c.name === 'fillText' && c.args[0] === '170.00');
    expect(text?.args[1]).toBe(794);
    expect(Number(price?.args[2])).toBeGreaterThan(120);
    expect(Number(text?.args[2])).toBeLessThan(120);
  });

  it('leaves the price off when the drawing says so, but still writes the text', () => {
    const fake = makeCtx();
    renderDrawing(fake.ctx, fixture('hline', { hidePrice: true, text: 'Only text' }), coords, TEST_THEME, fmt);
    expect(fake.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0])).toEqual(['Only text']);
    const bare = makeCtx();
    renderDrawing(bare.ctx, fixture('hline', { hidePrice: true }), coords, TEST_THEME, fmt);
    expect(bare.count('fillText')).toBe(0);
  });

  it('writes the text of a ray from where it starts', () => {
    const fake = makeCtx();
    renderDrawing(fake.ctx, fixture('hray', { text: 'From here' }), coords, TEST_THEME, fmt);
    expect(fake.calls.find((c) => c.name === 'fillText' && c.args[0] === 'From here')?.args[1]).toBe(156);
  });

  describe('the label of a drawing that is not a level', () => {
    const label = (fake: ReturnType<typeof makeCtx>, text: string) => fake.calls.find((c) => c.name === 'fillText' && c.args[0] === text);

    it('runs along a line, above it, from its left end, in its own colour', () => {
      const fake = makeCtx();
      // Drawn from right to left: the label still reads from left to right.
      renderDrawing(fake.ctx, drawingAt('trendline', [[300, 100], [100, 300]], { text: 'Breakout', textColor: '#00ff00' }), coords, TEST_THEME, fmt);
      expect(fake.calls.find((c) => c.name === 'translate')?.args).toEqual([100, 300]);
      expect(Number(fake.calls.find((c) => c.name === 'rotate')?.args[0])).toBeCloseTo(-Math.PI / 4, 10);
      expect(label(fake, 'Breakout')?.args[1]).toBe(6);
      expect(Number(label(fake, 'Breakout')?.args[2])).toBeLessThan(0);
      expect(fake.assigned('fillStyle')).toContain('#00ff00');
      expect(fake.depth()).toBe(0);
    });

    it('sits in the middle or at the right end of a line', () => {
      const middle = makeCtx();
      renderDrawing(middle.ctx, drawingAt('ray', [[100, 300], [300, 100]], { text: 'Mid', textAlign: 'center' }), coords, TEST_THEME, fmt);
      expect(Number(label(middle, 'Mid')?.args[1])).toBeCloseTo(Math.hypot(200, 200) / 2, 8);
      const right = makeCtx();
      renderDrawing(right.ctx, drawingAt('extendedLine', [[100, 300], [300, 100]], { text: 'End', textAlign: 'right' }), coords, TEST_THEME, fmt);
      expect(Number(label(right, 'End')?.args[1])).toBeCloseTo(Math.hypot(200, 200) - 6, 8);
    });

    it('sits above a shape, at its left edge or its right edge', () => {
      const left = makeCtx();
      renderDrawing(left.ctx, fixture('rect', { text: 'Zone' }), coords, TEST_THEME, fmt);
      expect(label(left, 'Zone')?.args[1]).toBe(106);
      expect(Number(label(left, 'Zone')?.args[2])).toBeLessThan(100);
      const right = makeCtx();
      renderDrawing(right.ctx, fixture('rect', { text: 'Zone', textAlign: 'right' }), coords, TEST_THEME, fmt);
      expect(label(right, 'Zone')?.args[1]).toBe(294);
    });

    it('goes just inside a shape that reaches the top of the plot', () => {
      const rect = makeCtx();
      renderDrawing(rect.ctx, drawingAt('rect', [[100, 2], [300, 200]], { text: 'Top' }), coords, TEST_THEME, fmt);
      expect(Number(label(rect, 'Top')?.args[2])).toBeGreaterThan(2);
      const vline = makeCtx();
      renderDrawing(vline.ctx, fixture('vline', { text: 'Earnings' }), coords, TEST_THEME, fmt);
      expect(label(vline, 'Earnings')?.args[1]).toBe(156);
      expect(Number(label(vline, 'Earnings')?.args[2])).toBeGreaterThan(0);
    });

    it('stays near the points of a drawing whose lines run to the edge of the plot', () => {
      const fake = makeCtx();
      renderDrawing(fake.ctx, drawingAt('pitchfork', [[100, 200], [200, 100], [200, 300]], { text: 'Fork', textAlign: 'right' }), coords, TEST_THEME, fmt);
      // The tines reach x = 800; the label stops 48 px past the right-most point.
      expect(label(fake, 'Fork')?.args[1]).toBe(200 + 48 - 6);
    });

    it('sits above the top level of a fib, between its points', () => {
      const fake = makeCtx();
      renderDrawing(fake.ctx, drawingAt('fib', [[100, 300], [200, 100]], { text: 'Swing', textAlign: 'right' }), coords, TEST_THEME, fmt);
      expect(label(fake, 'Swing')?.args[1]).toBe(194);
      expect(Number(label(fake, 'Swing')?.args[2])).toBeLessThan(100);
    });

    it('is not drawn for a text tool, whose text is what it shows', () => {
      const fake = makeCtx();
      renderDrawing(fake.ctx, fixture('note', { text: 'Hi', textColor: '#00ff00' }), coords, TEST_THEME, fmt);
      expect(fake.calls.filter((c) => c.name === 'fillText' && c.args[0] === 'Hi')).toHaveLength(1);
      expect(fake.assigned('fillStyle')).not.toContain('#00ff00');
    });
  });

  it('aligns a vertical line and spans the full height', () => {
    const fake = makeCtx();
    renderDrawing(fake.ctx, fixture('vline', { lineWidth: 1 }), coords, TEST_THEME, fmt);
    expect(fake.calls.find((c) => c.name === 'moveTo')?.args).toEqual([150.5, 0]);
    expect(fake.calls.find((c) => c.name === 'lineTo')?.args).toEqual([150.5, 400]);
    expect(fake.count('fillText')).toBe(0);
  });

  it('fills a rectangle at about 12% opacity and strokes its outline', () => {
    const fake = makeCtx();
    renderDrawing(fake.ctx, fixture('rect', { lineWidth: 2 }), coords, TEST_THEME, fmt);
    expect(RECT_FILL_ALPHA).toBeCloseTo(0.12, 5);
    expect(fake.assigned('globalAlpha')).toContain(RECT_FILL_ALPHA);
    expect(fake.calls.find((c) => c.name === 'fillRect')?.args).toEqual([100, 100, 200, 120]);
    expect(fake.calls.find((c) => c.name === 'rect')?.args).toEqual([100, 100, 200, 120]);
  });

  it('extends a ray to the plot edge', () => {
    const fake = makeCtx();
    renderDrawing(fake.ctx, drawingAt('ray', [[100, 100], [200, 110]]), coords, TEST_THEME, fmt);
    expect(fake.calls.find((c) => c.name === 'lineTo')?.args).toEqual([800, 170]);
  });

  it('draws three fib levels between its points, labelled in percent past their right end', () => {
    const fake = makeCtx();
    renderDrawing(fake.ctx, drawingAt('fib', [[100, 300], [200, 100]], { color: '#112233' }), coords, TEST_THEME, fmt);
    const labels = fake.calls.filter((c) => c.name === 'fillText');
    expect(labels.map((c) => c.args[0])).toEqual(['0.00%', '50.00%', '100.00%']);
    // Past the right end, just under each line, in the drawing's colour, and with no price.
    expect(labels.map((c) => c.args[1])).toEqual([208, 208, 208]);
    expect(labels.map((c) => Number(c.args[2]))).toEqual([105, 205, 305]);
    expect(fake.assigned('fillStyle').filter((value) => value === '#112233').length).toBeGreaterThanOrEqual(3);
    // Lines run from the left point to the right point, and nothing else is drawn: no bands, no connector.
    expect(fake.calls.filter((c) => c.name === 'moveTo').map((c) => c.args[0])).toEqual([100, 100, 100]);
    expect(fake.calls.filter((c) => c.name === 'lineTo').map((c) => c.args[0])).toEqual([200, 200, 200]);
    expect(fake.count('fillRect')).toBe(0);
  });

  it('skips drawings that are entirely off-screen or malformed', () => {
    const offscreen: Drawing[] = [
      drawingAt('hline', [[100, -500]]),
      drawingAt('vline', [[2000, 100]]),
      drawingAt('trendline', [[-900, 100], [-500, 200]]),
      drawingAt('rect', [[100, 900], [300, 1200]]),
      drawingAt('fib', [[100, -900], [300, -700]]),
      { ...drawingAt('trendline', [[1, 1], [2, 2]]), points: [] },
    ];
    for (const d of offscreen) {
      const fake = makeCtx();
      renderDrawing(fake.ctx, d, coords, TEST_THEME, fmt, { selected: true });
      expect(fake.calls).toHaveLength(0);
    }
  });

  it('restores the context even when the price formatter throws', () => {
    const fake = makeCtx();
    const boom = (): string => {
      throw new Error('formatter failed');
    };
    expect(() => renderDrawing(fake.ctx, fixture('hline'), coords, TEST_THEME, boom)).toThrow('formatter failed');
    expect(fake.depth()).toBe(0);
  });
});

describe('renderHandles', () => {
  it('draws one round handle per point in the theme colours', () => {
    const fake = makeCtx();
    renderHandles(fake.ctx, [{ x: 10, y: 20 }, { x: 30, y: 40 }], TEST_THEME);
    const arcs = fake.calls.filter((c) => c.name === 'arc');
    expect(arcs).toHaveLength(2);
    expect(arcs[0].args.slice(0, 3)).toEqual([10, 20, 5]);
    expect(fake.assigned('fillStyle')).toEqual([TEST_THEME.background]);
    expect(fake.assigned('strokeStyle')).toEqual([TEST_THEME.selection]);
    expect(fake.count('fill')).toBe(2);
    expect(fake.count('stroke')).toBe(2);
    expect(fake.depth()).toBe(0);
  });

  it('draws small solid dots for locked drawings and nothing for an empty list', () => {
    const locked = makeCtx();
    renderHandles(locked.ctx, [{ x: 10, y: 20 }], TEST_THEME, true);
    expect(locked.calls.find((c) => c.name === 'arc')?.args[2]).toBe(3);
    expect(locked.count('stroke')).toBe(0);
    const empty = makeCtx();
    renderHandles(empty.ctx, [], TEST_THEME);
    expect(empty.calls).toHaveLength(0);
  });
});

describe('layer.render', () => {
  it('does nothing and does not throw while the chart has no coordinate space', () => {
    const host = makeHost(null);
    const layer = createDrawingLayer(host);
    layer.setDrawings(DRAWING_TYPES.map((t) => fixture(t)));
    const fake = makeCtx();
    expect(() => layer.render(fake.ctx)).not.toThrow();
    expect(fake.calls).toHaveLength(0);
  });

  it('paints every type, in normal and selected state, with balanced save/restore', () => {
    const host = makeHost();
    const layer = createDrawingLayer(host);
    const drawings = DRAWING_TYPES.map((t) => fixture(t));
    layer.setDrawings(drawings);
    const plain = makeCtx();
    expect(() => layer.render(plain.ctx)).not.toThrow();
    expect(plain.count('arc')).toBe(0);
    expect(plain.depth()).toBe(0);
    expect(plain.underflowed()).toBe(false);

    const OWN_HANDLES: Partial<Record<DrawingType, number>> = { trendline: 2, ray: 2, hline: 1, hray: 1, vline: 1, rect: 4, fib: 2 };
    // Catalogue tools: one handle per stored point, none for freehand strokes.
    const expectedHandles = (d: Drawing): number =>
      OWN_HANDLES[d.type] ?? (DRAWING_TOOL_META[d.type].freehand ? 0 : d.points.length);
    for (const d of drawings) {
      layer.setSelected(d.id);
      const fake = makeCtx();
      expect(() => layer.render(fake.ctx)).not.toThrow();
      expect(fake.count('arc')).toBe(expectedHandles(d));
      expect(fake.count('save')).toBe(fake.count('restore'));
      expect(fake.depth()).toBe(0);
      expect(fake.underflowed()).toBe(false);
    }
  });

  it('formats labels from minTick by default and with the host formatter when given', () => {
    const host = makeHost(makeCoords({ minTick: 0.001 }));
    const layer = createDrawingLayer(host);
    layer.setDrawings([drawingAt('hline', [[150, 120]])]);
    const byTick = makeCtx();
    layer.render(byTick.ctx);
    expect(byTick.calls.find((c) => c.name === 'fillText')?.args[0]).toBe('170.000');

    host.formatPrice = (p) => `~${p}`;
    const byHost = makeCtx();
    layer.render(byHost.ctx);
    expect(byHost.calls.find((c) => c.name === 'fillText')?.args[0]).toBe('~170');
  });

  it('paints the in-progress preview of every tool while it is being placed', () => {
    for (const type of DRAWING_TYPES) {
      const host = makeHost();
      const layer = createDrawingLayer(host);
      layer.setTool(type);
      const idle = makeCtx();
      layer.render(idle.ctx);
      expect(idle.count('stroke')).toBe(0);

      layer.pointerMove(ptr(100, 100));
      layer.pointerDown(ptr(100, 100));
      layer.pointerUp(ptr(100, 100));
      if (layer.getTool() !== 'cursor') layer.pointerMove(ptr(260, 180));
      const fake = makeCtx();
      expect(() => layer.render(fake.ctx)).not.toThrow();
      expect(fake.count('stroke') + fake.count('fill') + fake.count('fillText')).toBeGreaterThan(0);
      expect(fake.depth()).toBe(0);
    }
  });

  it('shows where the first anchor of a two-point tool would land, and previews one-point tools under the pointer', () => {
    const host = makeHost();
    const layer = createDrawingLayer(host);
    layer.setTool('trendline');
    layer.pointerMove(ptr(100, 100));
    const twoPoint = makeCtx();
    layer.render(twoPoint.ctx);
    expect(twoPoint.calls.find((c) => c.name === 'arc')?.args.slice(0, 2)).toEqual([100, 100]);

    layer.setTool('hline');
    layer.pointerMove(ptr(100, 140));
    const onePoint = makeCtx();
    layer.render(onePoint.ctx);
    expect(onePoint.calls.find((c) => c.name === 'fillText')?.args[0]).toBe('165.00');
  });

  it('paints the dragged copy, not the stored drawing, during a drag', () => {
    const host = makeHost();
    const layer = createDrawingLayer(host);
    layer.setDrawings([drawingAt('hline', [[150, 120]], { lineWidth: 1 })]);
    layer.pointerDown(ptr(500, 120));
    layer.pointerMove(ptr(500, 200));
    const fake = makeCtx();
    layer.render(fake.ctx);
    expect(fake.calls.find((c) => c.name === 'fillText')?.args[0]).toBe('150.00');
    expect(layer.getDrawings()[0].points[0].price).toBe(170);
  });
});
