import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { CHART_TYPES, CHART_TYPE_LABELS } from '../../chart';
import type { ChartType } from '../../chart';
import { selectActiveAlertCount, useAlertsStore, useChartPrefsStore, useChartStore, useUiStore } from '../../store';
import type { Interval } from '../../types';
import { INTERVALS, INTERVAL_LABELS } from '../../types';
import type { IconName, SegmentOption } from '../../ui';
import {
  Badge,
  Button,
  Divider,
  Icon,
  IconButton,
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuRadioItem,
  MenuSeparator,
  SegmentedControl,
  Tooltip,
  focusAndReveal,
} from '../../ui';
import { HOTKEYS } from '../settings/shortcuts';
import { REDO_SHORTCUT, UNDO_SHORTCUT, redoDrawings, undoDrawings } from './lib/drawingCommands';
import { INTERVAL_SHORT_LABELS } from './lib/labels';
import { useOverflowCollapse } from './hooks/useOverflowCollapse';
import { useScrollEdges } from './hooks/useScrollEdges';
import { toggleReplay, useReplayStore } from './replay';
import './ChartToolbar.css';

/**
 * Chart controls rendered by the app shell in the top bar (desktop) or in a horizontally
 * scrollable row under it (tablet / phone): compare, interval picker, chart type, Indicators,
 * Alert and Replay buttons, undo / redo for drawings. Self-contained (reads and writes the chart store). Renders a single
 * element with role="toolbar" that never wraps; when `compact` is true it uses the tightest
 * presentation (e.g. a select-style interval menu instead of a segmented control).
 */
export interface ChartToolbarProps {
  compact?: boolean;
}

const CHART_TYPE_ICONS: Record<ChartType, IconName> = {
  candles: 'chart-candles',
  hollow: 'chart-hollow',
  bars: 'chart-bars',
  line: 'chart-line',
  area: 'chart-area',
};

const INTERVAL_OPTIONS: SegmentOption<Interval>[] = INTERVALS.map((interval) => ({
  value: interval,
  label: INTERVAL_SHORT_LABELS[interval],
  ariaLabel: INTERVAL_LABELS[interval],
}));

/**
 * The chart's top controls: compare symbols, interval, chart type (with the volume toggle),
 * Indicators, price alerts, bar replay and undo / redo for drawings, in one row that never wraps and scrolls sideways inside itself when it does
 * not fit. Left and Right arrows move between the controls; each is also a Tab stop.
 */
export function ChartToolbar({ compact = false }: ChartToolbarProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const interval = useChartStore((state) => state.interval);
  const chartType = useChartStore((state) => state.chartType);
  const showVolume = useChartStore((state) => state.showVolume);
  const indicatorCount = useChartStore((state) => state.indicators.length);
  const canUndo = useChartStore((state) => state.canUndo);
  const canRedo = useChartStore((state) => state.canRedo);
  const compareCount = useChartPrefsStore((state) => state.compareSymbols.length);
  const alertCount = useAlertsStore(selectActiveAlertCount);
  const replayOn = useReplayStore((state) => state.phase !== 'off');
  // Not enough room for the segmented control: use the interval menu, as in compact mode.
  const crowded = useOverflowCollapse(ref);
  const edges = useScrollEdges(ref);
  const intervalMenu = compact || crowded;

  /** Arrow keys the focused control did not use (a radio group uses them itself) move between controls. */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const stops = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"])'));
    const current = stops.findIndex((stop) => stop === document.activeElement);
    if (current === -1 || stops.length === 0) return;
    event.preventDefault();
    let next: number;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = stops.length - 1;
    else next = (current + (event.key === 'ArrowRight' ? 1 : -1) + stops.length) % stops.length;
    focusAndReveal(stops[next]);
  };

  return (
    <div
      ref={ref}
      className="k-chart-toolbar"
      role="toolbar"
      aria-label="Chart controls"
      aria-orientation="horizontal"
      data-compact={compact || undefined}
      data-more-start={edges.start ? '' : undefined}
      data-more-end={edges.end ? '' : undefined}
      onKeyDown={onKeyDown}
    >
      <IconButton
        icon="compare"
        label={compareCount > 0 ? `Compare symbols, ${compareCount} added` : 'Compare symbols'}
        tooltipPlacement="bottom"
        aria-haspopup="dialog"
        className="k-chart-toolbar__compare"
        data-active={compareCount > 0 || undefined}
        onClick={() => useUiStore.getState().openDialog('compare')}
      />

      <Divider orientation="vertical" className="k-chart-toolbar__divider" />

      {intervalMenu ? (
        <Menu
          label="Interval"
          trigger={
            <Tooltip content="Interval" describeChild={false}>
              <Button className="k-chart-toolbar__interval" trailingIcon="chevron-down" aria-label={`Interval: ${INTERVAL_LABELS[interval]}`}>
                <span className="num">{INTERVAL_SHORT_LABELS[interval]}</span>
              </Button>
            </Tooltip>
          }
        >
          <MenuGroup label="Interval">
            {INTERVALS.map((option) => (
              <MenuRadioItem key={option} checked={option === interval} onSelect={() => useChartStore.getState().setInterval(option)}>
                {INTERVAL_LABELS[option]}
              </MenuRadioItem>
            ))}
          </MenuGroup>
        </Menu>
      ) : (
        <SegmentedControl
          size="sm"
          aria-label="Interval"
          options={INTERVAL_OPTIONS}
          value={interval}
          onChange={(next) => useChartStore.getState().setInterval(next)}
        />
      )}

      <Menu
        label="Chart type"
        trigger={
          <Tooltip content="Chart type" describeChild={false}>
            <Button className="k-chart-toolbar__type" trailingIcon="chevron-down" aria-label={`Chart type: ${CHART_TYPE_LABELS[chartType]}`}>
              <Icon name={CHART_TYPE_ICONS[chartType]} size={16} />
            </Button>
          </Tooltip>
        }
      >
        <MenuGroup label="Chart type">
          {CHART_TYPES.map((type) => (
            <MenuRadioItem
              key={type}
              icon={CHART_TYPE_ICONS[type]}
              checked={type === chartType}
              onSelect={() => useChartStore.getState().setChartType(type)}
            >
              {CHART_TYPE_LABELS[type]}
            </MenuRadioItem>
          ))}
        </MenuGroup>
        <MenuSeparator />
        <MenuCheckboxItem checked={showVolume} onCheckedChange={() => useChartStore.getState().toggleVolume()}>
          Volume
        </MenuCheckboxItem>
      </Menu>

      <Divider orientation="vertical" className="k-chart-toolbar__divider" />

      <Button
        className="k-chart-toolbar__indicators"
        leadingIcon="indicator"
        aria-label={`Indicators, ${indicatorCount} on the chart`}
        aria-haspopup="dialog"
        onClick={() => useUiStore.getState().openDialog('indicators')}
      >
        <span>Indicators</span>
        {indicatorCount > 0 ? <Badge className="k-chart-toolbar__count num">{indicatorCount}</Badge> : null}
      </Button>

      {compact ? (
        <IconButton
          icon="bell"
          label={alertCount > 0 ? `Price alerts, ${alertCount} active` : 'Price alerts'}
          shortcut={HOTKEYS.createAlert[0]}
          tooltipPlacement="bottom"
          aria-haspopup="dialog"
          onClick={() => useUiStore.getState().openDialog('alerts')}
        />
      ) : (
        <Tooltip content="Price alerts" shortcut={HOTKEYS.createAlert[0]} placement="bottom" describeChild={false}>
          <Button
            variant="ghost"
            leadingIcon="bell"
            aria-label={alertCount > 0 ? `Alert, ${alertCount} active` : 'Alert'}
            aria-haspopup="dialog"
            onClick={() => useUiStore.getState().openDialog('alerts')}
          >
            <span>Alert</span>
            {alertCount > 0 ? <Badge className="k-chart-toolbar__count num">{alertCount}</Badge> : null}
          </Button>
        </Tooltip>
      )}

      {compact ? (
        <IconButton icon="replay" label="Bar replay" tooltipPlacement="bottom" pressed={replayOn} onClick={toggleReplay} />
      ) : (
        <Tooltip content={replayOn ? 'Leave the bar replay' : 'Replay history bar by bar'} placement="bottom" describeChild={false}>
          <Button variant="ghost" leadingIcon="replay" aria-pressed={replayOn} className="k-chart-toolbar__replay" onClick={toggleReplay}>
            Replay
          </Button>
        </Tooltip>
      )}

      <Divider orientation="vertical" className="k-chart-toolbar__divider" />

      <IconButton icon="undo" label="Undo drawing change" shortcut={UNDO_SHORTCUT} tooltipPlacement="bottom" disabled={!canUndo} onClick={undoDrawings} />
      <IconButton icon="redo" label="Redo drawing change" shortcut={REDO_SHORTCUT} tooltipPlacement="bottom" disabled={!canRedo} onClick={redoDrawings} />
    </div>
  );
}
