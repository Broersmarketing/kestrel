import { getDataSource, getSymbol } from '../../data';
import type { DataSourceId } from '../../types';
import { cx } from '../../ui';
import './SourceLogo.css';

/** Props for {@link SourceLogo}. */
export interface SourceLogoProps {
  /** The ticker whose data source is shown. Nothing is drawn for an unknown ticker. */
  symbol: string;
  /** Edge length in CSS pixels. Default 12. */
  size?: number;
  className?: string;
}

const BINANCE_MARK =
  'M16.624 13.9202l2.7175 2.7154-7.353 7.353-7.353-7.352 2.7175-2.7164 4.6355 4.6595 4.6356-4.6595zm4.6366-4.6366L24 12l-2.7154 2.7164L18.5682 12l2.6924-2.7164zm-9.272.001l2.7163 2.6914-2.7164 2.7174v-.001L9.2721 12l2.7164-2.7154zm-9.2722-.001L5.4088 12l-2.6914 2.6924L0 12l2.7164-2.7164zM11.9885.0115l7.353 7.329-2.7174 2.7154-4.6356-4.6356-4.6355 4.6595-2.7174-2.7154 7.353-7.353z';
const YAHOO_MARK = 'M4.2 7.2h3.1l1.9 4.9 1.9-4.9h3l-4.4 10.4H6.6l1.2-2.8zM15.6 7.2h3.2l-2.2 6.9h-2.6zM14.6 15.2a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6z';

function Mark({ source }: { source: DataSourceId }) {
  if (source === 'yahoo') {
    return (
      <>
        <rect width="24" height="24" rx="5" className="k-source-logo__tile k-source-logo__tile--yahoo" />
        <path d={YAHOO_MARK} className="k-source-logo__glyph k-source-logo__glyph--yahoo" />
      </>
    );
  }
  return (
    <>
      <rect width="24" height="24" rx="5" className="k-source-logo__tile k-source-logo__tile--binance" />
      <path d={BINANCE_MARK} transform="translate(3.6 3.6) scale(0.7)" className="k-source-logo__glyph k-source-logo__glyph--binance" />
    </>
  );
}

/**
 * The logo of the provider a ticker's prices come from (Yahoo Finance, or Binance for both its
 * spot pairs and its perpetuals), drawn small after the ticker. It is an image named after the
 * provider, so screen readers announce the source too, and it shows the name on hover.
 */
export function SourceLogo({ symbol, size = 12, className }: SourceLogoProps) {
  if (!getSymbol(symbol)) return null;
  const source = getDataSource(symbol);
  return (
    // The hover name is a title attribute on the wrapper, not an SVG <title>: that would become part
    // of the surrounding text (copying a ticker, or reading its text, would include it).
    <span className={cx('k-source-logo', className)} data-source={source.id} title={`Data from ${source.name}`}>
      <svg viewBox="0 0 24 24" width={size} height={size} role="img" aria-label={source.name} focusable="false">
        <Mark source={source.id} />
      </svg>
    </span>
  );
}
