import { useState } from 'react';
import type { CSSProperties } from 'react';
import { coinOfBase, logoUrl } from '../../data';
import { SERIES_COLORS } from '../../palette';
import type { SymbolInfo } from '../../types';
import { cx } from '../../ui';
import './SymbolAvatar.css';

/**
 * What a symbol's round icon stands for: the coin of a pair or contract, without any contract
 * multiplier (so BTCUSDT and BTC-PERP share one, as do 1000SATSUSDT and 1000SATS-PERP).
 */
export function avatarBase(info: SymbolInfo): string {
  return coinOfBase(info.symbol.replace(info.assetClass === 'perp' ? /-PERP$/ : /USDT$/, ''));
}

/** A stable colour per base, from the series palette, so the same coin always looks the same. */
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
 * A symbol's round icon: the coin's logo, from Binance's image server; otherwise, and until the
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
