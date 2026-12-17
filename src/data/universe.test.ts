import { searchSymbols } from './search';
import { BINANCE_PERPS } from './binancePerps.generated';
import { BINANCE_SPOT } from './binanceSpot.generated';
import { findInstrument, findInstrumentByTicker, getSymbol, listSymbols, requireInstrument } from './universe';

describe('universe', () => {
  it('lists every asset class with unique tickers and consistent tick sizes', () => {
    const all = listSymbols();
    expect(new Set(all.map((info) => info.symbol)).size).toBe(all.length);
    for (const assetClass of ['crypto', 'perp']) {
      expect(all.some((info) => info.assetClass === assetClass)).toBe(true);
    }
    for (const info of all) {
      expect(info.minTick).toBeCloseTo(1 / 10 ** info.pricePrecision, 12);
      expect(info).toMatchObject({ exchange: 'BINANCE', currency: 'USDT' });
    }
  });

  it('maps each instrument to one ticker on its Binance market', () => {
    const tickers = listSymbols().map((info) => {
      const instrument = requireInstrument(info.symbol);
      return `${instrument.source}:${instrument.ticker}`;
    });
    expect(new Set(tickers).size).toBe(tickers.length);
    for (const info of listSymbols()) {
      expect(requireInstrument(info.symbol).source).toBe(info.assetClass === 'perp' ? 'binance' : 'binance-spot');
    }
    expect(requireInstrument('btcusdt').ticker).toBe('BTCUSDT');
    expect(requireInstrument('BTC-PERP').ticker).toBe('BTCUSDT');
  });

  it('looks symbols up case-insensitively and reports unknown ones', () => {
    expect(getSymbol(' btcusdt ')?.symbol).toBe('BTCUSDT');
    expect(getSymbol('NOPE')).toBeUndefined();
    expect(findInstrument('nope')).toBeUndefined();
    expect(() => requireInstrument('NOPE')).toThrow(/NOPE/);
  });

  it('is searchable by ticker and by name', () => {
    // An exact ticker comes first, then ticker prefixes, then names.
    expect(searchSymbols('ethusdt')[0]?.symbol).toBe('ETHUSDT');
    expect(searchSymbols('ethereum')[0]?.symbol).toBe('ETHUSDT');
    expect(searchSymbols('bitcoin').some((info) => info.symbol === 'BTCUSDT')).toBe(true);
    expect(searchSymbols('zzzzzz')).toEqual([]);
  });

  it('describes perpetuals as USDT-quoted Binance contracts that trade around the clock', () => {
    const perps = listSymbols().filter((info) => info.assetClass === 'perp');
    expect(perps.length).toBeGreaterThanOrEqual(10);
    for (const info of perps) {
      expect(info.symbol).toMatch(/^[A-Z0-9]+-PERP$/);
      expect(info).toMatchObject({ exchange: 'BINANCE', currency: 'USDT', });
      expect(requireInstrument(info.symbol).ticker).toBe(`${info.symbol.replace('-PERP', '')}USDT`);
    }
    expect(getSymbol('btc-perp')).toMatchObject({ symbol: 'BTC-PERP', pricePrecision: 1, minTick: 0.1, qtyPrecision: 3 });
    // The public description does not leak how the data layer addresses the source.
    expect(getSymbol('BTC-PERP')).not.toHaveProperty('ticker');
    expect(getSymbol('BTC-PERP')).not.toHaveProperty('source');
  });

  it('finds a perpetual by our ticker, by the exchange ticker and by the word "perp"', () => {
    expect(searchSymbols('btc-perp')[0]?.symbol).toBe('BTC-PERP');
    expect(searchSymbols('btcperp')[0]?.symbol).toBe('BTC-PERP');
    // The exchange ticker is also the spot pair's own ticker: spot first, then the perpetual.
    expect(searchSymbols('ethusdt').slice(0, 2).map((info) => info.symbol)).toEqual(['ETHUSDT', 'ETH-PERP']);
    // Every perpetual matches "perp" by its ticker.
    const perpMatches = new Set(searchSymbols('perp').map((info) => info.symbol));
    expect(searchSymbols('', { assetClass: 'perp' }).every((info) => perpMatches.has(info.symbol))).toBe(true);
    // Spot stays first for a shared prefix; the perpetual follows.
    expect(searchSymbols('btcusd').slice(0, 2).map((info) => info.symbol)).toEqual(['BTCUSDT', 'BTC-PERP']);
    // Every market of Bitcoin is found by name (as is Bitcoin Cash, named after it).
    const bitcoin = searchSymbols('bitcoin').map((info) => info.symbol);
    expect(bitcoin[0]).toBe('BTCUSDT');
    expect(bitcoin).toEqual(expect.arrayContaining(['BTC-PERP', 'BCHUSDT', 'BCH-PERP']));
  });

  it('holds every USDT spot pair Binance lists, the major coins first', () => {
    const spot = listSymbols().filter((info) => info.assetClass === 'crypto');
    expect(spot).toHaveLength(BINANCE_SPOT.length);
    expect(listSymbols().slice(0, 3).map((info) => info.symbol)).toEqual(['BTCUSDT', 'ETHUSDT', 'SOLUSDT']);
    for (const [base] of BINANCE_SPOT) {
      expect(findInstrumentByTicker('binance-spot', `${base}USDT`)?.symbol).toBe(`${base}USDT`);
    }
    for (const info of spot) {
      // The shape persisted watchlists are checked against (src/store/market.ts).
      expect(info.symbol).toMatch(/^[A-Z0-9][A-Z0-9._/-]{0,19}$/);
    }
  });

  it('holds every USDT perpetual Binance lists, the hand-checked ones first, all in the ticker format the app stores', () => {
    const perps = listSymbols().filter((info) => info.assetClass === 'perp');
    expect(perps.length).toBeGreaterThanOrEqual(BINANCE_PERPS.length);
    expect(perps.slice(0, 3).map((info) => info.symbol)).toEqual(['BTC-PERP', 'ETH-PERP', 'SOL-PERP']);
    for (const [base] of BINANCE_PERPS) {
      const instrument = findInstrumentByTicker('binance', `${base}USDT`);
      expect(instrument?.symbol).toBe(`${base}-PERP`);
    }
    for (const info of perps) {
      // The shape persisted watchlists are checked against (src/store/market.ts).
      expect(info.symbol).toMatch(/^[A-Z0-9][A-Z0-9._/-]{0,19}$/);
      expect(info.pricePrecision).toBeGreaterThanOrEqual(0);
      expect(info.pricePrecision).toBeLessThanOrEqual(10);
      expect(info.qtyPrecision).toBeGreaterThanOrEqual(0);
      expect(info.name).toMatch(/ USDT Perpetual$/);
      expect(info.currency).toBe('USDT');
    }
    // A generated contract is found by ticker, exchange ticker and coin name.
    expect(searchSymbols('kas-perp')[0]?.symbol).toBe('KAS-PERP');
    expect(searchSymbols('kasusdt')[0]?.symbol).toBe('KAS-PERP');
    expect(searchSymbols('hyperlane', { assetClass: 'perp' })[0]?.symbol).toBe('HYPER-PERP');
  });
});
