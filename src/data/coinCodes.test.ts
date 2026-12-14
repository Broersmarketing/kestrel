import { assetCodes, coinOfBase, splitMultiplier } from './coinCodes';

describe('coin codes', () => {
  it('splits every contract multiplier Binance writes off the coin', () => {
    expect(splitMultiplier('1000PEPE')).toEqual({ multiplier: '1000', coin: 'PEPE' });
    expect(splitMultiplier('10000SATS')).toEqual({ multiplier: '10000', coin: 'SATS' });
    expect(splitMultiplier('100000XYZ')).toEqual({ multiplier: '100000', coin: 'XYZ' });
    expect(splitMultiplier('1000000MOG')).toEqual({ multiplier: '1000000', coin: 'MOG' });
    expect(splitMultiplier('1MBABYDOGE')).toEqual({ multiplier: '1M', coin: 'BABYDOGE' });
    // A coin whose name starts with a digit is not a multiplier.
    expect(splitMultiplier('1INCH')).toBeNull();
    expect(splitMultiplier('BTC')).toBeNull();
    expect(coinOfBase('1000PEPE')).toBe('PEPE');
    expect(coinOfBase('BTC')).toBe('BTC');
  });

  it('looks a logo up under the base as written first, then under its coin', () => {
    expect(assetCodes('1000SATS')).toEqual(['1000SATS', 'SATS']);
    expect(assetCodes('BTC')).toEqual(['BTC']);
  });
});
