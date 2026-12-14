import { computePosition, parsePlacement } from './position';

const viewport = { width: 1000, height: 800 };
const floating = { width: 200, height: 100 };

describe('parsePlacement', () => {
  it('defaults to centre alignment', () => {
    expect(parsePlacement('top')).toEqual({ side: 'top', align: 'center' });
    expect(parsePlacement('bottom-start')).toEqual({ side: 'bottom', align: 'start' });
    expect(parsePlacement('left-end')).toEqual({ side: 'left', align: 'end' });
  });
});

describe('computePosition', () => {
  it('places below the anchor, aligned to its start edge', () => {
    const result = computePosition({ anchor: { left: 100, top: 100, width: 80, height: 30 }, floating, viewport, placement: 'bottom-start', offset: 6 });
    expect(result).toMatchObject({ left: 100, top: 136, side: 'bottom' });
  });

  it('centres on a bare side', () => {
    const result = computePosition({ anchor: { left: 400, top: 300, width: 100, height: 30 }, floating, viewport, placement: 'top', offset: 6 });
    expect(result).toMatchObject({ left: 350, top: 194, side: 'top' });
  });

  it('flips to the opposite side when there is no room', () => {
    const result = computePosition({ anchor: { left: 100, top: 740, width: 80, height: 30 }, floating, viewport, placement: 'bottom-start' });
    expect(result.side).toBe('top');
    expect(result.top).toBe(740 - 6 - 100);
  });

  it('does not flip when the opposite side is even tighter', () => {
    const result = computePosition({ anchor: { left: 100, top: 20, width: 80, height: 700 }, floating, viewport, placement: 'bottom' });
    expect(result.side).toBe('bottom');
  });

  it('shifts along the edge to stay inside the viewport padding', () => {
    const right = computePosition({ anchor: { left: 950, top: 100, width: 40, height: 30 }, floating, viewport, placement: 'bottom-start', padding: 8 });
    expect(right.left).toBe(1000 - 200 - 8);
    const left = computePosition({ anchor: { left: 0, top: 100, width: 40, height: 30 }, floating, viewport, placement: 'bottom-end', padding: 8 });
    expect(left.left).toBe(8);
  });

  it('pins an oversized panel to the padding edge', () => {
    const result = computePosition({ anchor: { left: 10, top: 10, width: 10, height: 10 }, floating: { width: 2000, height: 100 }, viewport, placement: 'bottom', padding: 8 });
    expect(result.left).toBe(8);
  });

  it('anchors to a point for context menus and flips horizontally', () => {
    const result = computePosition({ anchor: { left: 990, top: 400, width: 0, height: 0 }, floating, viewport, placement: 'right-start', offset: 0 });
    expect(result.side).toBe('left');
    expect(result.left).toBe(790);
    expect(result.top).toBe(400);
  });

  it('mirrors start/end in right-to-left layouts', () => {
    const result = computePosition({ anchor: { left: 400, top: 100, width: 100, height: 30 }, floating, viewport, placement: 'bottom-start', rtl: true });
    expect(result.left).toBe(300);
  });

  it('reports the space available on the chosen side', () => {
    const result = computePosition({ anchor: { left: 100, top: 100, width: 80, height: 30 }, floating, viewport, placement: 'bottom', offset: 6, padding: 8 });
    expect(result.available).toBe(800 - 130 - 8 - 6);
  });
});
