import { searchSymbols } from './search';
import { BINANCE_PERPS } from './binancePerps.generated';
import { findInstrument, findInstrumentByTicker, getSymbol, isGeneratedUsListing, listSymbols, requireInstrument } from './universe';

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
      // Perpetuals and USDT spot pairs come from Binance, everything else from Yahoo Finance.
      expect(requireInstrument(info.symbol).source).toBe(info.assetClass === 'perp' ? 'binance' : info.currency === 'USDT' ? 'binance-spot' : 'yahoo');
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
    // An exact ticker comes first (AAP is Advance Auto Parts); then ticker prefixes, hand-picked first.
    expect(searchSymbols('aap').slice(0, 2).map((info) => info.symbol)).toEqual(['AAP', 'AAPL']);
    expect(searchSymbols('apple')[0]?.symbol).toBe('AAPL');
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
    // The exchange ticker is also the spot pair's own ticker: spot first, then the perpetual.
    expect(searchSymbols('ethusdt').slice(0, 2).map((info) => info.symbol)).toEqual(['ETHUSDT', 'ETH-PERP']);
    // Every perpetual matches "perp" by its ticker, ahead of companies named "Perp…" (Perpetua Resources).
    const perpMatches = searchSymbols('perp');
    const perpCount = searchSymbols('', { assetClass: 'perp' }).length;
    expect(perpMatches.slice(0, perpCount).every((info) => info.assetClass === 'perp')).toBe(true);
    // Spot stays first for the spot ticker (Yahoo's, then Binance's); the perpetual follows.
    expect(searchSymbols('btcusd').slice(0, 3).map((info) => info.symbol)).toEqual(['BTCUSD', 'BTCUSDT', 'BTC-PERP']);
    // Every market of Bitcoin is found by name (as is Bitcoin Cash, named after it).
    const bitcoin = searchSymbols('bitcoin').map((info) => info.symbol);
    expect(bitcoin[0]).toBe('BTCUSD');
    expect(bitcoin).toEqual(expect.arrayContaining(['BTCUSDT', 'BTC-PERP', 'BCHUSDT', 'BCH-PERP']));
  });

  it('holds every US-listed stock and ETF, hand-picked ones first, then by market value', () => {
    const stocks = listSymbols().filter((info) => info.assetClass === 'stock');
    const etfs = listSymbols().filter((info) => info.assetClass === 'etf');
    expect(stocks.length).toBeGreaterThan(4000);
    expect(etfs.length).toBeGreaterThan(3000);
    expect(stocks[0].symbol).toBe('AAPL');
    expect(isGeneratedUsListing('AAPL')).toBe(false);
    for (const symbol of ['BRK.B', 'TSM', 'ASML', 'SHEL', 'ARKK', 'IWF']) {
      expect(getSymbol(symbol)).toBeDefined();
      expect(isGeneratedUsListing(symbol)).toBe(true);
    }
    // Share classes are written with a dot here and a dash at Yahoo Finance.
    expect(requireInstrument('BRK.B')).toMatchObject({ ticker: 'BRK-B', source: 'yahoo', exchange: 'NYSE', session: 'us-equity', currency: 'USD', delayed: false });
    expect(getSymbol('ARKK')).toMatchObject({ assetClass: 'etf', category: 'Exchange-traded fund' });
    for (const info of [...stocks, ...etfs]) {
      expect(info.symbol).toMatch(/^[A-Z0-9][A-Z0-9._/-]{0,19}$/);
      expect([2, 4]).toContain(info.pricePrecision);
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
