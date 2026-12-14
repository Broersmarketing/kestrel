/**
 * Painter checks that do not need the whole engine: what reaches the canvas for axis labels and
 * for the dense (several bars per pixel) series and volume paths. Uses the recording fake context.
 */
import { FALLBACK_CHART_THEME } from '../../theme';
import { PriceScale } from '../priceScale';
import { TimeScale } from '../timeScale';
import type { FakeContext } from '../test-utils';
import { createFakeContext, makeCandles } from '../test-utils';
import type { TimeAxisTick } from './axes';
import { drawPriceAxisTicks, drawTimeAxis, priceAxisLabelCentre } from './axes';
import { drawSeries, isDense } from './candles';
import type { RenderContext } from './context';
import { AXIS_LABEL_HEIGHT } from './context';
import { drawGuides } from './indicators';
import { drawVolume } from './volume';
import type { ChartIndicator } from '../../types';

function rig(dpr = 1): { fake: FakeContext; rc: RenderContext } {
  const fake = createFakeContext();
  return { fake, rc: { ctx: fake.ctx, dpr, theme: { ...FALLBACK_CHART_THEME } } };
}

function texts(fake: FakeContext): string[] {
  return fake.calls.filter((c) => c.name === 'fillText').map((c) => String(c.args[0]));
}

describe('price axis tick labels', () => {
  const ys = [3, 40, 80, 120, 197];
  const labels = ['a', 'b', 'c', 'd', 'e'];

  it('skips labels that the pane edge would cut', () => {
    const { fake, rc } = rig();
    drawPriceAxisTicks(rc, 700, 10, 200, ys, labels);
    expect(texts(fake)).toEqual(['b', 'c', 'd']);
    // Drawn in container coordinates: pane top + pane-local y.
    const first = fake.calls.find((c) => c.name === 'fillText');
    expect(first?.args[2]).toBe(50);
  });

  it('skips labels that a filled marker label would cover, and keeps the neighbours', () => {
    const { fake, rc } = rig();
    drawPriceAxisTicks(rc, 700, 0, 200, ys, labels, [84]);
    expect(texts(fake)).toEqual(['b', 'd']);
    fake.reset();
    // A marker a full label away leaves the tick alone.
    drawPriceAxisTicks(rc, 700, 0, 200, ys, labels, [80 + AXIS_LABEL_HEIGHT]);
    expect(texts(fake)).toEqual(['b', 'c', 'd']);
  });

  it('keeps a filled label wholly inside its pane', () => {
    const half = AXIS_LABEL_HEIGHT / 2;
    expect(priceAxisLabelCentre(100, 0, 200)).toBe(100);
    expect(priceAxisLabelCentre(1, 0, 200)).toBe(half);
    expect(priceAxisLabelCentre(199, 0, 200)).toBe(200 - half);
    expect(priceAxisLabelCentre(-50, 20, 200)).toBe(20 + half);
  });
});

describe('time axis labels', () => {
  const tick = (x: number, text: string, major = false): TimeAxisTick => ({ x, text, major });

  it('draws labels that fit and leaves out ones cut by either edge of the plot', () => {
    const { fake, rc } = rig();
    // The fake context measures 6.5 px per character, so '2026' is 26 px wide.
    drawTimeAxis(rc, 300, 26, 600, 660, [
      tick(-5, '2025', true),
      tick(10, '2026', true),
      tick(14, 'Dec', true),
      tick(300, '10'),
      tick(590, '15:30'),
      tick(640, '16:00'),
    ]);
    expect(texts(fake)).toEqual(['Dec', '10']);
  });

  it('draws nothing for a collapsed axis', () => {
    const { fake, rc } = rig();
    drawTimeAxis(rc, 300, 0, 600, 660, [tick(300, '10')]);
    expect(fake.calls).toHaveLength(0);
  });
});

describe('dense series rendering', () => {
  const WIDTH = 400;

  function denseScene(count: number): { ts: TimeScale; ps: PriceScale; candles: ReturnType<typeof makeCandles> } {
    const candles = makeCandles(count);
    const ts = new TimeScale();
    ts.setData(candles, 60_000);
    ts.setWidth(WIDTH);
    ts.fitIndices(0, count - 1);
    const ps = new PriceScale();
    ps.setHeight(300);
    ps.setAutoRange(90, 110, 0.08, 0.08);
    return { ts, ps, candles };
  }

  it('is dense only when a bar is narrower than a wick', () => {
    expect(isDense(0.4, 1)).toBe(true);
    expect(isDense(1, 1)).toBe(false);
    // On high-density screens the wick is 2-3 device px, so anything under one CSS px is dense.
    expect(isDense(0.4, 3)).toBe(true);
    expect(isDense(0.9, 2)).toBe(true);
    expect(isDense(1, 2)).toBe(false);
    expect(isDense(1, 3)).toBe(false);
    expect(isDense(8, 2)).toBe(false);
  });

  it('never lets two columns share a device pixel on high-density screens', () => {
    // 20,000 bars (many per device pixel) and 640 bars (between one device and one CSS pixel each).
    for (const count of [20_000, 640]) {
      const { ts, ps, candles } = denseScene(count);
      for (const dpr of [1, 2, 3]) {
        for (const kind of ['series', 'volume'] as const) {
          const { fake, rc } = rig(dpr);
          if (kind === 'series') drawSeries(rc, 'candles', ts, ps, candles, 0, count - 1);
          else drawVolume(rc, ts, candles, 0, count - 1, 300);
          const rects = fake.calls.filter((c) => c.name === 'rect');
          expect(rects.length).toBeGreaterThan(0);
          expect(rects.length).toBeLessThanOrEqual(WIDTH * dpr + 1);
          // Both colour passes together: every column is one device pixel wide, on a whole
          // device pixel, and no device pixel is painted twice (the second pass would otherwise
          // paint over the first, and translucent volume would blend twice).
          const seen = new Set<number>();
          for (const r of rects) {
            const [x, , w] = r.args as number[];
            const column = x * dpr;
            expect(Math.abs(column - Math.round(column))).toBeLessThan(1e-9);
            expect(w * dpr).toBeCloseTo(1, 9);
            expect(seen.has(Math.round(column))).toBe(false);
            seen.add(Math.round(column));
          }
        }
      }
    }
  });

  it('merges bars into at most one column per pixel for every bar-based chart type', () => {
    const { ts, ps, candles } = denseScene(20_000);
    expect(isDense(ts.barSpacing, 1)).toBe(true);
    for (const type of ['candles', 'hollow', 'bars'] as const) {
      const { fake, rc } = rig();
      drawSeries(rc, type, ts, ps, candles, ts.firstVisible(), ts.lastVisible());
      const rects = fake.calls.filter((c) => c.name === 'rect');
      // 20,000 bars over 400 px: one high-low column per pixel, split over the two colour passes.
      expect(rects.length).toBeGreaterThan(WIDTH * 0.9);
      expect(rects.length).toBeLessThanOrEqual(WIDTH + 1);
      expect(fake.count('fill')).toBe(2);
      // Columns are one device pixel wide, on whole pixels, at least one pixel tall, and unique.
      const columns = new Set<number>();
      for (const r of rects) {
        const [x, , w, h] = r.args as number[];
        expect(Number.isInteger(x)).toBe(true);
        expect(w).toBe(1);
        expect(h).toBeGreaterThanOrEqual(1);
        columns.add(x);
      }
      expect(columns.size).toBe(rects.length);
    }
  });

  it('spans each column from the highest high to the lowest low of its bars', () => {
    const { ts, ps, candles } = denseScene(2_000);
    const { fake, rc } = rig();
    drawSeries(rc, 'candles', ts, ps, candles, 0, candles.length - 1);
    const rect = fake.calls.filter((c) => c.name === 'rect')[10];
    const [x, y, , h] = rect.args as number[];
    let high = -Infinity;
    let low = Infinity;
    for (let i = 0; i < candles.length; i++) {
      if (Math.round(ts.indexToX(i) - 0.5) !== x) continue;
      high = Math.max(high, candles[i].high);
      low = Math.min(low, candles[i].low);
    }
    expect(y).toBe(Math.round(ps.valueToY(high)));
    expect(y + h).toBe(Math.max(y + 1, Math.round(ps.valueToY(low))));
  });

  it('draws one shape per bar again once bars are at least a pixel wide', () => {
    const candles = makeCandles(200);
    const ts = new TimeScale();
    ts.setData(candles, 60_000);
    ts.setWidth(WIDTH);
    ts.fitIndices(0, 199);
    const ps = new PriceScale();
    ps.setHeight(300);
    ps.setAutoRange(90, 110, 0.08, 0.08);
    const { fake, rc } = rig();
    drawSeries(rc, 'candles', ts, ps, candles, 0, 199);
    // Spacing 2 px: thin high-low lines, one per bar.
    expect(fake.count('rect')).toBe(200);
  });

  it('merges volume per pixel column too, and skips empty input', () => {
    const { ts, candles } = denseScene(20_000);
    const { fake, rc } = rig();
    drawVolume(rc, ts, candles, ts.firstVisible(), ts.lastVisible(), 300);
    const rects = fake.calls.filter((c) => c.name === 'rect');
    expect(rects.length).toBeGreaterThan(WIDTH * 0.9);
    expect(rects.length).toBeLessThanOrEqual(WIDTH + 1);
    // Every bar sits on the pane floor and stays inside the volume zone.
    for (const r of rects) {
      const [, y, , h] = r.args as number[];
      expect(y + h).toBe(300);
      expect(h).toBeLessThanOrEqual(Math.round(300 * 0.18));
    }
    fake.reset();
    drawVolume(rc, ts, candles, 5, 4, 300);
    drawVolume(rc, ts, candles.map((c) => ({ ...c, volume: 0 })), 0, 100, 300);
    expect(fake.calls).toHaveLength(0);
  });
});

describe('indicator guides', () => {
  function rsi(guides: { value: number; label?: string }[]): ChartIndicator {
    return {
      instance: { id: 'rsi', type: 'rsi', params: {}, colors: ['#4f8ff7'], visible: true },
      shortName: 'RSI',
      placement: 'pane',
      result: { plots: [], guides, fixedRange: { min: 0, max: 100 } },
    };
  }

  function paneScale(height: number): PriceScale {
    const ps = new PriceScale();
    ps.setHeight(height);
    ps.setAutoRange(0, 100, 0.06, 0.06);
    return ps;
  }

  it('draws a dashed line and a label per guide, using the explicit label when given', () => {
    const { fake, rc } = rig();
    drawGuides(rc, paneScale(120), rsi([{ value: 30 }, { value: 70, label: 'Overbought' }, { value: 400 }, { value: NaN }]), 500, 2);
    expect(fake.count('stroke')).toBe(2);
    expect(texts(fake)).toEqual(['30.00', 'Overbought']);
    // Lines are dashed and the dash is reset afterwards.
    const dashes = fake.calls.filter((c) => c.name === 'setLineDash').map((c) => (c.args[0] as number[]).length);
    expect(dashes).toEqual([2, 0, 2, 0]);
  });

  it('keeps every line but drops labels that would overprint in a short pane', () => {
    const { fake, rc } = rig();
    drawGuides(rc, paneScale(36), rsi([{ value: 70 }, { value: 50 }, { value: 30 }]), 500, 2);
    expect(fake.count('stroke')).toBe(3);
    const drawn = fake.calls.filter((c) => c.name === 'fillText');
    expect(drawn.length).toBeLessThan(3);
    const ys = drawn.map((c) => c.args[2] as number);
    for (let i = 1; i < ys.length; i++) expect(Math.abs(ys[i] - ys[i - 1])).toBeGreaterThanOrEqual(12);
  });

  it('does nothing without guides', () => {
    const { fake, rc } = rig();
    drawGuides(rc, paneScale(120), rsi([]), 500, 2);
    expect(fake.calls).toHaveLength(0);
  });
});
