import { useMemo } from 'react';
import { formatPrice } from '../../lib/format';
import type { SymbolInfo } from '../../types';
import { useMinuteNow } from './hooks';
import { sessionHours } from './session';

/** Props for {@link AboutInstrument}. */
export interface AboutInstrumentProps {
  info: SymbolInfo;
}

/**
 * Reference facts about the instrument: category, quote currency, tick size and the regular
 * trading hours in exchange time and in the viewer's time zone.
 */
export function AboutInstrument({ info }: AboutInstrumentProps) {
  const now = useMinuteNow();
  const hours = useMemo(() => sessionHours(info.session, now), [info.session, now]);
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
          <dt>Regular hours</dt>
          <dd>
            <span className="k-details__hours">{hours.exchange}</span>
            {hours.local ? <span className="k-details__hours k-details__hours--local">{hours.local}</span> : null}
          </dd>
        </div>
      </dl>
    </section>
  );
}
