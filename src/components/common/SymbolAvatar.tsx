import { useState } from 'react';
import type { CSSProperties } from 'react';
import { coinOfBase, logoUrl } from '../../data';
import { SERIES_COLORS } from '../../palette';
import type { SymbolInfo } from '../../types';
import { cx } from '../../ui';
import './SymbolAvatar.css';

/**
 * What a symbol's round icon stands for: the coin of a pair or contract, without any contract
 * multiplier (so BTCUSD, BTCUSDT and BTC-PERP share one, as do 1000SATSUSDT and 1000SATS-PERP),
 * the base currency of a forex pair, otherwise the ticker without its exchange suffix.
 */
export function avatarBase(info: SymbolInfo): string {
  const { symbol } = info;
  if (info.assetClass === 'perp') return coinOfBase(symbol.replace(/-PERP$/, ''));
  if (info.assetClass === 'crypto') return coinOfBase(symbol.replace(/(USDT|USD)$/, ''));
  if (info.assetClass === 'forex') return symbol.slice(0, 3);
  return symbol.replace(/\..*$/, '');
}

/** A stable colour per base, from the series palette, so the same company or coin always looks the same. */
function hueOf(base: string): string {
  let hash = 0;
  for (let i = 0; i < base.length; i += 1) hash = (hash * 31 + base.charCodeAt(i)) >>> 0;
  return SERIES_COLORS[hash % SERIES_COLORS.length];
}

/** Props for {@link SymbolAvatar}. */
export interface SymbolAvatarProps {
  info: SymbolInfo;
  /** Diameter in CSS pixels. Omit to take it from CSS (`--k-symbol-avatar-size`, default 32px). */
  size?: number;
  className?: string;
}

/**
 * A symbol's round icon: the coin's logo for crypto pairs and perpetuals (from Binance's image
 * server), the company's or fund's for stocks and ETFs (from Parqet); otherwise, and until the
 * logo has loaded or if it cannot be, the first letter of what it trades on a tint of its colour.
 * Decorative: the ticker next to it names the symbol.
 */
export function SymbolAvatar({ info, size, className }: SymbolAvatarProps) {
  const base = avatarBase(info);
  const logo = logoUrl(info.symbol);
  const [state, setState] = useState<{ logo: string | null; status: 'loading' | 'loaded' | 'failed' }>({ logo, status: 'loading' });
  // Reused for another symbol: start over.
  const status = state.logo === logo ? state.status : 'loading';
  return (
    <span
      className={cx('k-symbol-avatar', className)}
      aria-hidden="true"
      data-logo={status === 'loaded' || undefined}
      data-kind={info.assetClass === 'stock' || info.assetClass === 'etf' ? 'company' : undefined}
      style={{ ...(size === undefined ? {} : { '--k-symbol-avatar-size': `${size}px` }), '--k-symbol-avatar-hue': hueOf(base) } as CSSProperties}
    >
      {base.charAt(0)}
      {logo !== null && status !== 'failed' ? (
        <img
          className="k-symbol-avatar__logo"
          src={logo}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          onLoad={() => setState({ logo, status: 'loaded' })}
          onError={() => setState({ logo, status: 'failed' })}
        />
      ) : null}
    </span>
  );
}
