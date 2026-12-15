import type { DrawingBar } from './types';
import { volumeProfile } from './volumeProfile';

function bar(low: number, high: number, volume: number, up = true): DrawingBar {
  return { time: 0, open: up ? low : high, high, low, close: up ? high : low, volume };
}

describe('volumeProfile', () => {
  it('is null without bars or without volume', () => {
    expect(volumeProfile([])).toBeNull();
    expect(volumeProfile([bar(10, 20, 0)])).toBeNull();
  });

  it('spreads each bar over the rows it spans and splits rising from falling volume', () => {
    // Four rows of 10 between 100 and 140.
    const profile = volumeProfile([bar(100, 140, 400), bar(110, 129, 200, false)], 4);
    expect(profile).not.toBeNull();
    expect(profile?.low).toBe(100);
    expect(profile?.high).toBe(140);
    expect(profile?.step).toBe(10);
    expect(profile?.up).toEqual([100, 100, 100, 100]);
    expect(profile?.down).toEqual([0, 100, 100, 0]);
    expect(profile?.total).toBe(600);
    expect(profile?.max).toBe(200);
  });

  it('finds the point of control and grows the value area to 70% of the volume', () => {
    const profile = volumeProfile([bar(100, 109, 10), bar(110, 119, 60), bar(120, 129, 20), bar(130, 140, 10)], 4);
    expect(profile?.poc).toBe(1);
    // 60 of 100 at the point of control; the busier neighbour (row 2) takes it to 80.
    expect(profile?.valueLow).toBe(1);
    expect(profile?.valueHigh).toBe(2);
  });

  it('puts a bar that touches the very top in the last row, and copes with a flat range', () => {
    const top = volumeProfile([bar(100, 140, 40), bar(140, 140, 10)], 4);
    expect(top?.up).toEqual([10, 10, 10, 20]);
    const flat = volumeProfile([bar(50, 50, 7)], 24);
    expect(flat?.up).toEqual([7]);
    expect(flat?.poc).toBe(0);
  });
});
