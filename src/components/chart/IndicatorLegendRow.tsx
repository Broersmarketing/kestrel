import type { CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { formatIndicatorLabel } from '../../indicators';
import { formatPrice } from '../../lib/format';
import { useChartStore } from '../../store';
import { IconButton, Menu, MenuItem } from '../../ui';
import { removeIndicatorWithUndo } from './lib/indicatorCommands';
import { useChartView } from './viewStore';
import type { ChartViewState, LegendIndicator } from './viewStore';

const NO_VALUES: readonly (number | null)[] = Object.freeze([]);

/** Plot values of `indicator` at the crosshair, or at the newest bar when there is no crosshair. */
function valuesAt(state: ChartViewState, indicator: LegendIndicator): readonly (number | null)[] {
  // No values while hidden, and none while another series loads (the old bars are on their way out).
  if (!indicator.instance.visible || state.status !== 'ready') return NO_VALUES;
  if (state.crosshair) {
    return state.crosshair.indicatorValues.find((entry) => entry.id === indicator.instance.id)?.values ?? NO_VALUES;
  }
  return indicator.result.plots.map((plot) => plot.values[plot.values.length - 1] ?? null);
}

/** Props for {@link IndicatorLegendRow}. */
export interface IndicatorLegendRowProps {
  indicator: LegendIndicator;
  /** Decimals of the charted symbol, used when the indicator does not set its own precision. */
  pricePrecision: number;
  /** Render the Settings / Hide / Remove buttons. Default true. */
  showActions?: boolean;
  /** Fold the three buttons into one "actions" menu button (narrow plots). Default false. */
  compactActions?: boolean;
  /** Element to render as. 'li' inside the main legend list, 'div' for a pane legend. */
  as?: 'li' | 'div';
}

/**
 * One indicator in a chart legend: its label ("EMA 20"), one value per plot next to a colour key
 * (at the crosshair, else the latest), and Settings, Hide / Show and Remove buttons (one "actions"
 * menu button on narrow plots). The buttons fade in on hover and on keyboard focus and are always
 * visible on touch screens. A hidden indicator stays listed, dimmed and marked "hidden", so it can
 * be shown again.
 */
export function IndicatorLegendRow({ indicator, pricePrecision, showActions = true, compactActions = false, as: Tag = 'li' }: IndicatorLegendRowProps) {
  const { instance, result } = indicator;
  const values = useChartView(useShallow((state) => valuesAt(state, indicator)));
  const openSettings = useChartView((state) => state.openSettings);
  const label = formatIndicatorLabel(instance);
  const precision = result.precision ?? pricePrecision;
  const toggleVisible = (): void => useChartStore.getState().toggleIndicatorVisible(instance.id);

  return (
    <Tag className="k-legend-row" data-hidden={instance.visible ? undefined : ''}>
      <span className="k-legend-row__label">{label}</span>
      {instance.visible ? (
        <span className="k-legend-row__values">
          {result.plots.map((plot, index) => (
            <span key={plot.key} className="k-legend-row__value">
              <span
                className="k-legend-row__key"
                data-style={plot.style}
                style={{ '--k-key': instance.colors[plot.colorSlot] ?? instance.colors[0] } as CSSProperties}
                aria-hidden="true"
              />
              <span className="sr-only">{plot.label}</span>
              <span className="num">{formatPrice(values[index], precision)}</span>
            </span>
          ))}
        </span>
      ) : (
        <span className="k-legend-row__state">hidden</span>
      )}
      {!showActions ? null : compactActions ? (
        <span className="k-legend-row__actions" data-compact="">
          <Menu label={`${label} actions`} placement="bottom-end" trigger={<IconButton size="sm" icon="more" label={`${label} actions`} />}>
            <MenuItem icon="sliders" onSelect={() => openSettings(instance.id)}>
              Settings
            </MenuItem>
            <MenuItem icon={instance.visible ? 'eye-off' : 'eye'} onSelect={toggleVisible}>
              {instance.visible ? 'Hide' : 'Show'}
            </MenuItem>
            <MenuItem icon="close" destructive onSelect={() => removeIndicatorWithUndo(instance)}>
              Remove
            </MenuItem>
          </Menu>
        </span>
      ) : (
        <span className="k-legend-row__actions">
          <IconButton size="sm" icon="sliders" label={`${label} settings`} onClick={() => openSettings(instance.id)} />
          <IconButton size="sm" icon={instance.visible ? 'eye' : 'eye-off'} label={instance.visible ? `Hide ${label}` : `Show ${label}`} onClick={toggleVisible} />
          <IconButton size="sm" icon="close" label={`Remove ${label}`} onClick={() => removeIndicatorWithUndo(instance)} />
        </span>
      )}
    </Tag>
  );
}
