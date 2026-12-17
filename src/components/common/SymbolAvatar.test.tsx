import type { SymbolInfo } from '../../types';
import { avatarBase } from './SymbolAvatar';

const info = (symbol: string, assetClass: SymbolInfo['assetClass']): SymbolInfo => ({ symbol, assetClass }) as SymbolInfo;

describe('avatarBase', () => {
  it('gives one coin one icon on every market, whatever its contract multiplier', () => {
    expect(avatarBase(info('BTCUSDT', 'crypto'))).toBe('BTC');
    expect(avatarBase(info('BTCUSDT', 'crypto'))).toBe('BTC');
    expect(avatarBase(info('BTC-PERP', 'perp'))).toBe('BTC');
    expect(avatarBase(info('1000SATSUSDT', 'crypto'))).toBe('SATS');
    expect(avatarBase(info('1000SATS-PERP', 'perp'))).toBe('SATS');
    expect(avatarBase(info('10000SATS-PERP', 'perp'))).toBe('SATS');
    expect(avatarBase(info('1MBABYDOGE-PERP', 'perp'))).toBe('BABYDOGE');
    expect(avatarBase(info('1INCH-PERP', 'perp'))).toBe('1INCH');
  });

  it('uses the base currency of a pair and the ticker without its exchange suffix otherwise', () => {
    expect(avatarBase(info('EURUSD', 'forex'))).toBe('EUR');
    expect(avatarBase(info('ASML.AS', 'stock'))).toBe('ASML');
  });
});
