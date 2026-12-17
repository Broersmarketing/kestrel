import { COIN_LOGOS, COIN_LOGO_HOST } from './coinLogos.generated';
import { coinLogoUrl, coinOf } from './coinLogos';
import { logoUrl } from './logos';
import { listSymbols } from './universe';

describe('coin logos', () => {
  it('finds the coin a symbol trades on every market', () => {
    expect(coinOf('BTCUSDT')).toBe('BTC');
    expect(coinOf('BTC-PERP')).toBe('BTC');
    expect(coinOf('1000PEPE-PERP')).toBe('PEPE');
    expect(coinOf('1000SATSUSDT')).toBe('SATS');
    expect(coinOf('1000SATS-PERP')).toBe('SATS');
    expect(coinOf('btc-perp')).toBe('BTC');
    expect(coinOf('NOPE')).toBeNull();
  });

  it('gives one logo on Binance’s image server per coin, and none to other symbols', () => {
    const bitcoin = coinLogoUrl('BTCUSDT');
    expect(bitcoin).toBe(`${COIN_LOGO_HOST}${COIN_LOGOS.BTC}`);
    expect(bitcoin?.startsWith('https://bin.bnbstatic.com/')).toBe(true);
    expect(coinLogoUrl('BTC-PERP')).toBe(bitcoin);
    expect(coinLogoUrl('1000PEPE-PERP')).toBe(`${COIN_LOGO_HOST}${COIN_LOGOS.PEPE}`);
    // 1000SATS is an asset of its own on Binance: its logo is listed under that code, not SATS.
    expect(COIN_LOGOS['1000SATS']).toBeDefined();
    expect(coinLogoUrl('1000SATSUSDT')).toBe(`${COIN_LOGO_HOST}${COIN_LOGOS['1000SATS']}`);
    expect(coinLogoUrl('1000SATS-PERP')).toBe(coinLogoUrl('1000SATSUSDT'));
    expect(coinLogoUrl('NOPE')).toBeNull();
  });

  it('covers the major coins and most Binance markets', () => {
    for (const symbol of ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'LINKUSDT', 'LTCUSDT']) expect(coinLogoUrl(symbol)).not.toBeNull();
    const coins = listSymbols();
    const withLogo = coins.filter((info) => coinLogoUrl(info.symbol) !== null);
    expect(withLogo.length / coins.length).toBeGreaterThan(0.7);
  });

  it('lists only plain image paths', () => {
    for (const path of Object.values(COIN_LOGOS)) expect(path).toMatch(/^[A-Za-z0-9/_.-]+\.(png|jpe?g|svg|webp)$/);
  });
});

describe('logoUrl', () => {
  it('is the coin’s logo, or none for an unknown symbol', () => {
    expect(logoUrl('BTC-PERP')).toBe(coinLogoUrl('BTC-PERP'));
    expect(logoUrl('ETHUSDT')).toBe(coinLogoUrl('ETHUSDT'));
    expect(logoUrl('NOPE')).toBeNull();
  });
});
