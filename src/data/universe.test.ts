import { searchSymbols } from './search';
import { findInstrument, getSymbol, listSymbols, requireInstrument } from './universe';

describe('universe', () => {
  it('lists every asset class with unique tickers and consistent tick sizes', () => {
    const all = listSymbols();
    expect(new Set(all.map((info) => info.symbol)).size).toBe(all.length);
    for (const assetClass of ['stock', 'etf', 'forex', 'crypto', 'perp', 'index']) {
      expect(all.some((info) => info.assetClass === assetClass)).toBe(true);
    }
    for (const info of all) {
      expect(info.minTick).toBeCloseTo(1 / 10 ** info.pricePrecision, 12);
      expect(info.tradable).toBe(info.assetClass !== 'index');
    }
  });

  it('maps each instrument to one source ticker in the form its asset class uses', () => {
    const tickers = listSymbols().map((info) => {
      const instrument = requireInstrument(info.symbol);
      return `${instrument.source}:${instrument.ticker}`;
    });
    expect(new Set(tickers).size).toBe(tickers.length);
    for (const info of listSymbols()) {
      expect(requireInstrument(info.symbol).source).toBe(info.assetClass === 'perp' ? 'binance' : 'yahoo');
    }
    expect(requireInstrument('eurusd').ticker).toBe('EURUSD=X');
    expect(requireInstrument('BTCUSD').ticker).toBe('BTC-USD');
    expect(requireInstrument('SPX').ticker).toBe('^GSPC');
    expect(requireInstrument('AAPL').ticker).toBe('AAPL');
  });

  it('looks symbols up case-insensitively and reports unknown ones', () => {
    expect(getSymbol(' aapl ')?.symbol).toBe('AAPL');
    expect(getSymbol('NOPE')).toBeUndefined();
    expect(findInstrument('nope')).toBeUndefined();
    expect(() => requireInstrument('NOPE')).toThrow(/NOPE/);
  });

  it('is searchable by ticker and by name', () => {
    expect(searchSymbols('aap')[0]?.symbol).toBe('AAPL');
    expect(searchSymbols('bitcoin').some((info) => info.symbol === 'BTCUSD')).toBe(true);
    expect(searchSymbols('zzzzzz')).toEqual([]);
  });

  it('describes perpetuals as USDT-quoted Binance contracts that trade around the clock', () => {
    const perps = listSymbols().filter((info) => info.assetClass === 'perp');
    expect(perps.length).toBeGreaterThanOrEqual(10);
    for (const info of perps) {
      expect(info.symbol).toMatch(/^[A-Z0-9]+-PERP$/);
      expect(info).toMatchObject({ exchange: 'BINANCE', currency: 'USDT', session: 'crypto', tradable: true });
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
    expect(searchSymbols('ethusdt')[0]?.symbol).toBe('ETH-PERP');
    expect(searchSymbols('perp').every((info) => info.assetClass === 'perp')).toBe(true);
    expect(searchSymbols('', { assetClass: 'perp' }).length).toBe(searchSymbols('perp').length);
    // Spot stays first for the spot ticker; the perpetual follows.
    expect(searchSymbols('btcusd').map((info) => info.symbol)).toEqual(['BTCUSD', 'BTC-PERP']);
    expect(searchSymbols('bitcoin').map((info) => info.symbol)).toEqual(['BTCUSD', 'BTC-PERP']);
  });
});
