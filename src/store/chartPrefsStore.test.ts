import {
  CANDLE_PRESETS,
  COMPARE_COLORS,
  MAX_COMPARE_SYMBOLS,
  compareColor,
  resetChartPrefsStore,
  sanitizeCandleColors,
  sanitizeChartPrefs,
  useChartPrefsStore,
} from './chartPrefsStore';

vi.mock('../data', async () => (await import('./testing/fakeData')).fakeDataModule);

const prefs = () => useChartPrefsStore.getState();

beforeEach(() => {
  localStorage.clear();
  resetChartPrefsStore();
});

describe('useChartPrefsStore', () => {
  it('starts with the grid and every line shown and nothing compared', () => {
    expect(prefs()).toMatchObject({ showGrid: true, showTradingLines: true, showAlertLines: true, compareSymbols: [], candleColors: null });
  });

  it('adds comparison symbols once each, canonically, up to the limit', () => {
    expect(prefs().addCompareSymbol('ethusdt').ok).toBe(true);
    expect(prefs().addCompareSymbol('ETHUSDT')).toMatchObject({ ok: false, error: 'ETHUSDT is already on the chart.' });
    expect(prefs().addCompareSymbol('NOPE')).toMatchObject({ ok: false });
    expect(prefs().compareSymbols).toEqual(['ETHUSDT']);
    prefs().removeCompareSymbol('ETHUSDT');
    expect(prefs().compareSymbols).toEqual([]);
  });

  it('refuses more than MAX_COMPARE_SYMBOLS', () => {
    const symbols = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'TSLA', 'XRPUSDT', 'ADAUSDT', 'META', 'BTC-PERP'];
    for (const symbol of symbols) prefs().addCompareSymbol(symbol);
    expect(prefs().compareSymbols).toHaveLength(MAX_COMPARE_SYMBOLS);
    prefs().clearCompareSymbols();
    expect(prefs().compareSymbols).toEqual([]);
  });

  it('toggles the grid and the line groups', () => {
    prefs().setShowGrid(false);
    prefs().setShowTradingLines(false);
    prefs().setShowAlertLines(false);
    expect(prefs()).toMatchObject({ showGrid: false, showTradingLines: false, showAlertLines: false });
  });
});

describe('compareColor', () => {
  it('colours a symbol by its position in the list', () => {
    expect(compareColor(['BTCUSDT', 'ETHUSDT'], 'ETHUSDT')).toBe(COMPARE_COLORS[1]);
    expect(compareColor(['BTCUSDT'], 'SOLUSDT')).toBe(COMPARE_COLORS[0]);
  });
});

describe('sanitizeChartPrefs', () => {
  it('drops unknown and repeated symbols and falls back for bad flags', () => {
    expect(sanitizeChartPrefs({ showGrid: 'no', showAlertLines: false, compareSymbols: ['ethusdt', 'ETHUSDT', 'NOPE', 3] })).toEqual({
      showGrid: true,
      showTradingLines: true,
      showAlertLines: false,
      compareSymbols: ['ETHUSDT'],
      candleColors: null,
    });
    expect(sanitizeChartPrefs(undefined).compareSymbols).toEqual([]);
  });
});

describe('candle colours', () => {
  const BASE = { upBody: '#111111', downBody: '#222222', upBorder: '#111111', downBorder: '#222222', upWick: '#111111', downWick: '#222222' };

  it('follow the theme until one colour is set, then start from the colours on screen', () => {
    expect(prefs().candleColors).toBeNull();
    prefs().setCandleColor('upWick', '#abcdef', BASE);
    expect(prefs().candleColors).toEqual({ ...BASE, upWick: '#abcdef' });
    prefs().setCandleColor('downBody', 'transparent', BASE);
    expect(prefs().candleColors?.downBody).toBe('transparent');
  });

  it('ignore invalid colours, apply presets and go back to the theme', () => {
    prefs().setCandleColor('upBody', 'url(evil)', BASE);
    expect(prefs().candleColors).toBeNull();
    prefs().setCandleColors(CANDLE_PRESETS[0].colors);
    expect(prefs().candleColors).toEqual(CANDLE_PRESETS[0].colors);
    prefs().setCandleColors({ ...BASE, upBody: 'nope!' });
    expect(prefs().candleColors).toEqual(CANDLE_PRESETS[0].colors);
    prefs().setCandleColors(null);
    expect(prefs().candleColors).toBeNull();
  });

  it('are kept only when the persisted set is complete and valid', () => {
    expect(sanitizeCandleColors(BASE)).toEqual(BASE);
    expect(sanitizeCandleColors({ ...BASE, upWick: 42 })).toBeNull();
    expect(sanitizeChartPrefs({ candleColors: BASE }).candleColors).toEqual(BASE);
    expect(sanitizeChartPrefs({ candleColors: 'red' }).candleColors).toBeNull();
  });
});
