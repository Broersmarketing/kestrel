import { PriceScale, paddedRange } from './priceScale';

describe('paddedRange', () => {
  it('adds the requested padding above and below', () => {
    const r = paddedRange(100, 200, 0.08, 0.08);
    const span = r.max - r.min;
    expect((r.max - 200) / span).toBeCloseTo(0.08);
    expect((100 - r.min) / span).toBeCloseTo(0.08);
  });

  it('supports asymmetric padding (volume zone at the bottom)', () => {
    const r = paddedRange(100, 200, 0.08, 0.22);
    const span = r.max - r.min;
    expect((100 - r.min) / span).toBeCloseTo(0.22);
    expect((r.max - 200) / span).toBeCloseTo(0.08);
  });

  it('centres a flat series instead of collapsing', () => {
    const r = paddedRange(50, 50, 0.08, 0.08);
    expect(r.max).toBeGreaterThan(50);
    expect(r.min).toBeLessThan(50);
    expect((r.max + r.min) / 2).toBeCloseTo(50);
    // 1% of the value is the visible span of the data band.
    expect(r.max - r.min).toBeCloseTo(0.5 / 0.84);
  });

  it('uses minSpan for flat and near-flat series', () => {
    const r = paddedRange(1.08, 1.08, 0, 0, 0.0008);
    expect(r.max - r.min).toBeCloseTo(0.0008);
    const near = paddedRange(1.08, 1.08001, 0, 0, 0.0008);
    expect(near.max - near.min).toBeCloseTo(0.0008);
    expect((near.max + near.min) / 2).toBeCloseTo(1.080005);
  });

  it('handles zero, huge and tiny values', () => {
    const zero = paddedRange(0, 0, 0.08, 0.08);
    expect(zero.max).toBeGreaterThan(zero.min);
    const btc = paddedRange(99_000, 101_000, 0.08, 0.08);
    expect(btc.min).toBeLessThan(99_000);
    expect(btc.max).toBeGreaterThan(101_000);
    const fx = paddedRange(0.00001, 0.00003, 0.08, 0.08);
    expect(fx.min).toBeLessThan(0.00001);
    expect(fx.max).toBeGreaterThan(0.00003);
    expect(Number.isFinite(fx.min) && Number.isFinite(fx.max)).toBe(true);
  });

  it('swaps reversed input and neutralises non-finite input', () => {
    const r = paddedRange(10, 5, 0, 0);
    expect(r).toEqual({ min: 5, max: 10 });
    expect(paddedRange(NaN, 5, 0.1, 0.1)).toEqual({ min: 0, max: 1 });
    expect(paddedRange(Infinity, -Infinity, 0.1, 0.1)).toEqual({ min: 0, max: 1 });
  });
});

describe('PriceScale', () => {
  function scale(): PriceScale {
    const s = new PriceScale();
    s.setHeight(400);
    s.setAutoRange(100, 200, 0, 0);
    return s;
  }

  it('maps values to pixels with larger values higher up', () => {
    const s = scale();
    expect(s.valueToY(200)).toBeCloseTo(0);
    expect(s.valueToY(100)).toBeCloseTo(400);
    expect(s.valueToY(150)).toBeCloseTo(200);
    expect(s.yToValue(100)).toBeCloseTo(175);
    expect(s.yToValue(s.valueToY(133.3))).toBeCloseTo(133.3);
  });

  it('auto range reports whether it changed', () => {
    const s = scale();
    expect(s.setAutoRange(100, 200, 0, 0)).toBe(false);
    expect(s.setAutoRange(100, 210, 0, 0)).toBe(true);
    expect(s.max).toBe(210);
  });

  it('scales about the centre and enters manual mode', () => {
    const s = scale();
    s.scaleBy(2);
    expect(s.mode).toBe('manual');
    expect(s.min).toBeCloseTo(50);
    expect(s.max).toBeCloseTo(250);
    expect(s.valueToY(150)).toBeCloseTo(200);
    s.scaleBy(0.25);
    expect(s.min).toBeCloseTo(125);
    expect(s.max).toBeCloseTo(175);
  });

  it('ignores auto ranges while manual and resumes after resetAuto', () => {
    const s = scale();
    s.scaleBy(2);
    expect(s.setAutoRange(0, 10, 0, 0)).toBe(false);
    expect(s.max).toBeCloseTo(250);
    s.resetAuto();
    expect(s.mode).toBe('auto');
    expect(s.setAutoRange(0, 10, 0, 0)).toBe(true);
    expect(s.max).toBe(10);
  });

  it('pans by pixels: dragging down reveals higher prices', () => {
    const s = scale();
    s.shiftPx(40);
    expect(s.mode).toBe('manual');
    expect(s.min).toBeCloseTo(110);
    expect(s.max).toBeCloseTo(210);
    // The value that was at y = 100 is now at y = 140.
    expect(s.valueToY(175)).toBeCloseTo(140);
  });

  it('survives degenerate input', () => {
    const s = new PriceScale();
    expect(s.yToValue(10)).toBeCloseTo(0.5);
    s.shiftPx(10);
    expect(s.mode).toBe('auto');
    s.setHeight(100);
    s.scaleBy(0);
    s.scaleBy(NaN);
    expect(s.mode).toBe('auto');
    for (let i = 0; i < 400; i++) s.scaleBy(0.01);
    expect(s.max).toBeGreaterThan(s.min);
    for (let i = 0; i < 400; i++) s.scaleBy(100);
    expect(Number.isFinite(s.max - s.min)).toBe(true);
  });
});
