import { useChartStore } from '../../store';
import { Icon, Tooltip, VisuallyHidden, cx } from '../../ui';
import { useShellStore } from './shellStore';
import { useDataSource } from './useDataSource';
import { useDataStatus } from './useDataStatus';
import './DataBadge.css';

/** Props for {@link DataBadge}. */
export interface DataBadgeProps {
  /** Show only how fresh the prices are ("Delayed", "3 s refresh", "Real-time") instead of the full data-source label (narrow top bars). */
  short?: boolean;
  className?: string;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The persistent data-source notice: a badge button that names where the charted symbol's prices
 * come from and how fresh they are (delayed, refreshed every few seconds, or real-time while a
 * stream is delivering them), and opens the dialog
 * explaining the data. While that source cannot be reached it says so instead, because the numbers
 * on screen are then older than usual.
 */
export function DataBadge({ short = false, className }: DataBadgeProps) {
  const setAboutOpen = useShellStore((state) => state.setAboutOpen);
  const symbol = useChartStore((state) => state.symbol);
  const source = useDataSource(symbol);
  const status = useDataStatus(source.id);
  const offline = status.state === 'error';
  const text = offline ? (short ? 'No data' : 'Data source unreachable') : short ? capitalise(source.note) : source.label;
  const fresh =
    source.kind === 'delayed'
      ? `Prices come from ${source.name} and can be delayed.`
      : source.kind === 'live'
        ? `Prices are streamed from ${source.name} in real time.`
        : `Prices come from ${source.name} and are refreshed every ${Math.round(source.refreshMs / 1000)} seconds, not streamed.`;
  const tip = offline ? `${status.message ?? `${source.name} cannot be reached.`} Prices on screen are not updating.` : `${fresh} Open the explanation.`;
  return (
    <Tooltip content={tip} placement="bottom">
      <button
        type="button"
        className={cx('k-data-badge', offline && 'k-data-badge--offline', className)}
        aria-haspopup="dialog"
        onClick={() => setAboutOpen(true)}
      >
        <Icon name={offline ? 'warning' : source.kind === 'live' ? 'check' : 'clock'} size={14} />
        <span className="k-data-badge__text">{text}</span>
        <VisuallyHidden>{short && !offline ? ' prices: about this data' : ': about this data'}</VisuallyHidden>
      </button>
    </Tooltip>
  );
}
