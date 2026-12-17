import { COIN_LOGOS, COIN_LOGO_HOST } from './coinLogos.generated';
import { coinLogoUrl, coinOf } from './coinLogos';
import { companyLogoUrl, logoUrl } from './logos';
import { listSymbols } from './universe';

describe('coin logos', () => {
  it('finds the coin a symbol trades on every market', () => {
    expect(coinOf('BTCUSDT')).toBe('BTC');
    expect(coinOf('BTCUSDT')).toBe('BTC');
    expect(coinOf('BTC-PERP')).toBe('BTC');
    expect(coinOf('1000PEPE-PERP')).toBe('PEPE');
    expect(coinOf('1000SATSUSDT')).toBe('SATS');
    expect(coinOf('1000SATS-PERP')).toBe('SATS');
    expect(coinOf('btc-perp')).toBe('BTC');
    expect(coinOf('AAPL')).toBeNull();
    expect(coinOf('EURUSD')).toBeNull();
    expect(coinOf('NOPE')).toBeNull();
  });

  it('gives one logo on Binance’s image server per coin, and none to other symbols', () => {
    const bitcoin = coinLogoUrl('BTCUSDT');
    expect(bitcoin).toBe(`${COIN_LOGO_HOST}${COIN_LOGOS.BTC}`);
    expect(bitcoin?.startsWith('https://bin.bnbstatic.com/')).toBe(true);
    expect(coinLogoUrl('BTCUSDT')).toBe(bitcoin);
    expect(coinLogoUrl('BTC-PERP')).toBe(bitcoin);
    expect(coinLogoUrl('1000PEPE-PERP')).toBe(`${COIN_LOGO_HOST}${COIN_LOGOS.PEPE}`);
    // 1000SATS is an asset of its own on Binance: its logo is listed under that code, not SATS.
    expect(COIN_LOGOS['1000SATS']).toBeDefined();
    expect(coinLogoUrl('1000SATSUSDT')).toBe(`${COIN_LOGO_HOST}${COIN_LOGOS['1000SATS']}`);
    expect(coinLogoUrl('1000SATS-PERP')).toBe(coinLogoUrl('1000SATSUSDT'));
    expect(coinLogoUrl('AAPL')).toBeNull();
    expect(coinLogoUrl('SPX')).toBeNull();
  });

  it('covers every coin quoted in dollars and most Binance markets', () => {
    for (const symbol of ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'LINKUSDT', 'LTCUSDT']) expect(coinLogoUrl(symbol)).not.toBeNull();
    const coins = listSymbols().filter((info) => info.assetClass === 'crypto' || info.assetClass === 'perp');
    const withLogo = coins.filter((info) => coinLogoUrl(info.symbol) !== null);
    expect(withLogo.length / coins.length).toBeGreaterThan(0.7);
  });

  it('lists only plain image paths', () => {
    for (const path of Object.values(COIN_LOGOS)) expect(path).toMatch(/^[A-Za-z0-9/_.-]+\.(png|jpe?g|svg|webp)$/);
  });
});

describe('company logos', () => {
  it('asks Parqet by Yahoo Finance ticker for stocks and ETFs, here and abroad', () => {
    expect(companyLogoUrl('AAPL')).toBe('https://assets.parqet.com/logos/symbol/AAPL?format=png&size=100');
    expect(companyLogoUrl('SPY')).toBe('https://assets.parqet.com/logos/symbol/SPY?format=png&size=100');
    // Share classes are written with a dash at Yahoo Finance.
    expect(companyLogoUrl('BRK.B')).toBe('https://assets.parqet.com/logos/symbol/BRK-B?format=png&size=100');
  });

  it('has none for currency pairs, indices and coins', () => {
    expect(companyLogoUrl('EURUSD')).toBeNull();
    expect(companyLogoUrl('SPX')).toBeNull();
    expect(companyLogoUrl('BTCUSDT')).toBeNull();
    expect(companyLogoUrl('BTC-PERP')).toBeNull();
    expect(companyLogoUrl('NOPE')).toBeNull();
  });

  it('gives each symbol at most one logo: the coin’s or the company’s', () => {
    expect(logoUrl('BTC-PERP')).toBe(coinLogoUrl('BTC-PERP'));
    expect(logoUrl('AAPL')).toBe(companyLogoUrl('AAPL'));
    expect(logoUrl('EURUSD')).toBeNull();
  });
});
