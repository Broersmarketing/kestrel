/**
 * Candle colours: each part of a candle (body, border, wick) is filled in its own colour per
 * direction, hollow and transparent bodies leave only the border, and narrow bars fall back to the
 * colour that shows.
 */
import { FALLBACK_CHART_THEME } from '../../theme';
import type { CandleColors, ChartTheme } from '../../types';
import { candleAccent, candleColorsOf } from '../../types';
import { PriceScale } from '../priceScale';
import { TimeScale } from '../timeScale';
import { drawSeries } from './candles';
import type { RenderContext } from './context';
import type { Candle } from '../../../types';

interface Fill {
  color: string;
  rects: number;
  rule: string | undefined;
}

/** A context that records, for every fill, its colour and how many rects the path held. */
function recorder(): { ctx: CanvasRenderingContext2D; fills: Fill[] } {
  const fills: Fill[] = [];
  let rects = 0;
  const ctx = {
    fillStyle: '',
    beginPath: () => {
      rects = 0;
    },
    rect: () => {
      rects += 1;
    },
    fill: (rule?: string) => fills.push({ color: String(ctx.fillStyle), rects, rule }),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, fills };
}

const CUSTOM: CandleColors = {
  upBody: '#00ff00',
  downBody: '#ff0000',
  upBorder: '#ffffff',
  downBorder: '#000000',
  upWick: '#aaaaaa',
  downWick: '#555555',
};

/** Two rising and one falling bar, all with wicks above and below the body. */
const BARS: Candle[] = [
  { time: 0, open: 100, high: 110, low: 90, close: 105, volume: 1 },
  { time: 60_000, open: 105, high: 112, low: 95, close: 98, volume: 1 },
  { time: 120_000, open: 98, high: 108, low: 92, close: 104, volume: 1 },
];

function draw(theme: ChartTheme, type: 'candles' | 'hollow' | 'bars', spacing = 'wide'): Fill[] {
  const ts = new TimeScale();
  ts.setData(BARS, 60_000);
  ts.setWidth(spacing === 'wide' ? 300 : 6);
  ts.fitIndices(0, BARS.length - 1);
  const ps = new PriceScale();
  ps.setHeight(300);
  ps.setAutoRange(85, 115, 0, 0);
  const { ctx, fills } = recorder();
  const rc: RenderContext = { ctx, dpr: 1, theme };
  drawSeries(rc, type, ts, ps, BARS, 0, BARS.length - 1);
  return fills.filter((fill) => fill.rects > 0);
}

describe('candle colours', () => {
  it('fills wicks, bodies and borders in their own colours per direction', () => {
    const fills = draw({ ...FALLBACK_CHART_THEME, candles: CUSTOM }, 'candles');
    expect(fills).toEqual([
      { color: '#aaaaaa', rects: 4, rule: undefined }, // two rising bars, wick above and below
      { color: '#00ff00', rects: 2, rule: undefined },
      { color: '#ffffff', rects: 4, rule: 'evenodd' }, // outer and inner rect per rising body
      { color: '#555555', rects: 2, rule: undefined },
      { color: '#ff0000', rects: 1, rule: undefined },
      { color: '#000000', rects: 2, rule: 'evenodd' },
    ]);
  });

  it('skips the border pass when it would repeat the body colour (the theme default)', () => {
    const fills = draw({ ...FALLBACK_CHART_THEME }, 'candles');
    expect(fills.map((fill) => fill.color)).toEqual([
      FALLBACK_CHART_THEME.up,
      FALLBACK_CHART_THEME.up,
      FALLBACK_CHART_THEME.down,
      FALLBACK_CHART_THEME.down,
    ]);
  });

  it('leaves rising hollow bodies empty, outlined in the rising border colour', () => {
    const fills = draw({ ...FALLBACK_CHART_THEME, candles: CUSTOM }, 'hollow');
    expect(fills.filter((fill) => fill.color === '#00ff00')).toEqual([]);
    expect(fills).toContainEqual({ color: '#ffffff', rects: 4, rule: 'evenodd' });
  });

  it('draws OHLC bars and too-narrow candles in the visible accent colour', () => {
    const transparent = { ...CUSTOM, upBody: 'transparent' };
    const bars = draw({ ...FALLBACK_CHART_THEME, candles: transparent }, 'bars');
    expect(bars.map((fill) => fill.color)).toEqual(['#ffffff', '#ff0000']);
    const thin = draw({ ...FALLBACK_CHART_THEME, candles: transparent }, 'candles', 'thin');
    expect(thin.map((fill) => fill.color)).toEqual(['#ffffff', '#ff0000']);
  });
});

describe('candleColorsOf / candleAccent', () => {
  it('falls back to the up and down colours, and from a transparent body to the border', () => {
    expect(candleColorsOf({ up: 'u', down: 'd' })).toEqual({ upBody: 'u', downBody: 'd', upBorder: 'u', downBorder: 'd', upWick: 'u', downWick: 'd' });
    expect(candleColorsOf({ up: 'u', down: 'd', candles: CUSTOM })).toBe(CUSTOM);
    expect(candleAccent(CUSTOM, true)).toBe('#00ff00');
    expect(candleAccent({ ...CUSTOM, downBody: ' Transparent ' }, false)).toBe('#000000');
  });
});
