import { formatPrice } from '../../lib/format';
import type { SymbolInfo } from '../../types';

/** Props for {@link AboutInstrument}. */
export interface AboutInstrumentProps {
  info: SymbolInfo;
}

/**
 * Reference facts about the instrument: category, quote currency, tick size and trading
 * hours.
 */
export function AboutInstrument({ info }: AboutInstrumentProps) {
  const headingId = `k-details-about-${info.symbol}`;
  return (
    <section className="k-details__section" aria-labelledby={headingId}>
      <h3 id={headingId} className="k-details__heading">
        About this instrument
      </h3>
      <dl className="k-details__about">
        <div>
          <dt>Category</dt>
          <dd>{info.category}</dd>
        </div>
        <div>
          <dt>Quote currency</dt>
          <dd>{info.currency}</dd>
        </div>
        <div>
          <dt>Tick size</dt>
          <dd className="num">{formatPrice(info.minTick, info.pricePrecision)}</dd>
        </div>
        <div>
          <dt>Trading hours</dt>
          <dd>Every day, around the clock</dd>
        </div>
      </dl>
    </section>
  );
}
