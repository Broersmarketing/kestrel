import { useRef } from 'react';
import { localTimeZoneLabel } from '../../lib/format';
import { useChartStore } from '../../store';
import { RANGE_PRESETS, isIntraday } from '../../types';
import { Icon, Popover, Tooltip } from '../../ui';
import { useDataSource } from '../common/useDataSource';
import { useScrollEdges } from './hooks/useScrollEdges';
import { barsLabel } from './lib/labels';
import { SessionStatus } from './SessionStatus';
import './RangeBar.css';

/**
 * The strip under the chart: time-range presets as toggle buttons (the active one is pressed),
 * then how bar times are shown, the session status of the charted symbol and the data-source
 * label. On narrow layouts the presets scroll sideways instead of wrapping.
 */
export function RangeBar() {
  const symbol = useChartStore((state) => state.symbol);
  const interval = useChartStore((state) => state.interval);
  const activePreset = useChartStore((state) => state.activeRangePreset);
  const source = useDataSource(symbol);
  const presetsRef = useRef<HTMLDivElement | null>(null);
  const edges = useScrollEdges(presetsRef);
  const timeNote = isIntraday(interval) ? `Times in ${localTimeZoneLabel()}` : 'Session dates';

  return (
    <footer className="k-rangebar">
      <div
        ref={presetsRef}
        className="k-rangebar__presets"
        role="group"
        aria-label="Time range"
        data-more-start={edges.start ? '' : undefined}
        data-more-end={edges.end ? '' : undefined}
      >
        {RANGE_PRESETS.map((preset) => (
          <Tooltip key={preset.id} content={`${preset.ariaLabel}, ${barsLabel(preset.interval)}`} describeChild={false}>
            <button
              type="button"
              className="k-rangebar__preset"
              aria-pressed={activePreset === preset.id}
              aria-label={preset.ariaLabel}
              onClick={() => useChartStore.getState().applyRangePreset(preset.id)}
            >
              {preset.label}
            </button>
          </Tooltip>
        ))}
      </div>
      <div className="k-rangebar__info">
        <span className="k-rangebar__note">
          <span className="k-rangebar__interval">{barsLabel(interval)} · </span>
          {timeNote}
        </span>
        <SessionStatus symbol={symbol} />
        <Popover
          aria-label="About the data"
          placement="top-end"
          className="k-rangebar__about"
          trigger={
            <button type="button" className="k-rangebar__source">
              <Icon name="clock" size={12} />
              <span>{source.label}</span>
            </button>
          }
        >
          <p className="k-rangebar__about-text">{source.description}</p>
        </Popover>
      </div>
    </footer>
  );
}
