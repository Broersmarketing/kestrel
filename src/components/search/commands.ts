/**
 * The commands Quick search offers: every chart, tool, panel, layout and app action, as plain
 * data, so the palette can filter them and tests can check them.
 */
import { CHART_TYPES, CHART_TYPE_LABELS } from '../../chart';
import type { ChartApi } from '../../chart';
import { INDICATOR_DEFS } from '../../indicators';
import { useChartStore, useUiStore } from '../../store';
import { INTERVALS, INTERVAL_LABELS } from '../../types';
import type { Breakpoint, IconName } from '../../ui';
import { toast } from '../../ui';
import { getActiveChartView } from '../chart/activeChart';
import { toggleReplay } from '../chart/replay';
import { copySnapshot, downloadSnapshot } from '../chart/lib/snapshot';
import { toggleFullscreen } from '../layout/fullscreen';
import { toggleSidebar, toggleTrading } from '../layout/panels';
import { openManageLayouts, openSaveLayoutAs, saveLayout } from '../layouts/layoutActions';
import { HOTKEYS } from '../settings/shortcuts';
import { openSymbolSearch } from './openSymbolSearch';

/** One action in Quick search. */
export interface Command {
  id: string;
  label: string;
  group: string;
  icon?: IconName;
  /** Extra words it can be found by. */
  keywords?: string;
  shortcut?: string;
  run: () => void;
}

/** Runs `action` on the mounted chart's engine, or says there is none. */
function withChart(action: (chart: ChartApi) => void): () => void {
  return () => {
    const chart = getActiveChartView()?.getState().chart;
    if (chart) action(chart);
    else toast({ id: 'quick-search', title: 'No chart is showing', description: 'Open the chart, then try again.' });
  };
}

/** Every command, in display order. `breakpoint` decides how the panel toggles behave. */
export function buildCommands(breakpoint: Breakpoint): Command[] {
  const chart = useChartStore.getState();
  const ui = useUiStore.getState();
  const commands: Command[] = [
    { id: 'symbol-search', group: 'Symbol', label: 'Search symbols…', icon: 'search', shortcut: HOTKEYS.search[1], keywords: 'ticker change', run: () => openSymbolSearch() },
    { id: 'compare', group: 'Symbol', label: 'Compare symbols…', icon: 'compare', keywords: 'add overlay versus vs', run: () => ui.openDialog('compare') },
    ...INTERVALS.map((interval) => ({
      id: `interval-${interval}`,
      group: 'Interval',
      label: `Interval: ${INTERVAL_LABELS[interval]}`,
      icon: 'clock' as IconName,
      keywords: `${interval} timeframe resolution`,
      run: () => useChartStore.getState().setInterval(interval),
    })),
    ...CHART_TYPES.map((type) => ({
      id: `type-${type}`,
      group: 'Chart type',
      label: `Chart type: ${CHART_TYPE_LABELS[type]}`,
      icon: 'chart' as IconName,
      keywords: 'style series',
      run: () => useChartStore.getState().setChartType(type),
    })),
    { id: 'volume', group: 'Chart', label: chart.showVolume ? 'Hide volume' : 'Show volume', icon: 'chart-bars', run: () => useChartStore.getState().toggleVolume() },
    { id: 'reset-view', group: 'Chart', label: 'Reset chart view', icon: 'refresh', shortcut: 'r', keywords: 'zoom default', run: withChart((engine) => engine.resetView()) },
    { id: 'fit-all', group: 'Chart', label: 'Fit all loaded bars', icon: 'fit', keywords: 'zoom out everything', run: withChart((engine) => engine.fitAll()) },
    { id: 'latest', group: 'Chart', label: 'Jump to the newest bar', icon: 'jump-latest', keywords: 'realtime latest', run: withChart((engine) => engine.scrollToRealtime()) },
    { id: 'chart-settings', group: 'Chart', label: 'Chart settings…', icon: 'gear', keywords: 'grid preferences appearance', run: () => ui.openDialog('chartSettings') },
    ...INDICATOR_DEFS.map((def) => ({
      id: `indicator-${def.type}`,
      group: 'Indicators',
      label: `Add indicator: ${def.name}`,
      icon: 'indicator' as IconName,
      keywords: `${def.shortName} ${def.category} study`,
      run: () => {
        const result = useChartStore.getState().addIndicator(def.type);
        toast(result.ok ? { id: 'quick-search', tone: 'success', title: `${def.shortName} added` } : { id: 'quick-search', tone: 'danger', title: 'Indicator not added', description: result.error });
      },
    })),
    { id: 'indicators', group: 'Indicators', label: 'Indicators…', icon: 'indicator', run: () => ui.openDialog('indicators') },
    { id: 'alerts', group: 'Tools', label: 'Price alerts…', icon: 'bell', shortcut: HOTKEYS.createAlert[0], keywords: 'create alert notify', run: () => ui.openDialog('alerts') },
    { id: 'replay', group: 'Tools', label: 'Bar replay', icon: 'replay', keywords: 'history playback backtest', run: toggleReplay },
    { id: 'screenshot', group: 'Tools', label: 'Download chart image', icon: 'download', shortcut: HOTKEYS.screenshot[0], keywords: 'screenshot snapshot png', run: () => void downloadSnapshot() },
    { id: 'screenshot-copy', group: 'Tools', label: 'Copy chart image', icon: 'camera', keywords: 'screenshot snapshot clipboard', run: () => void copySnapshot() },
    { id: 'fullscreen', group: 'Tools', label: 'Full screen', icon: 'fullscreen', keywords: 'maximise maximize', run: toggleFullscreen },
    { id: 'sidebar', group: 'Panels', label: 'Show or hide the watchlist and details', icon: 'panel-right', shortcut: HOTKEYS.toggleSidebar[0], run: () => toggleSidebar(breakpoint) },
    { id: 'trading', group: 'Panels', label: 'Show or hide the paper trading panel', icon: 'panel-bottom', shortcut: HOTKEYS.toggleTrading[0], keywords: 'trade orders positions', run: () => toggleTrading(breakpoint) },
    { id: 'layout-save', group: 'Layout', label: 'Save layout', icon: 'save', shortcut: HOTKEYS.saveLayout[0], run: saveLayout },
    { id: 'layout-save-as', group: 'Layout', label: 'Save layout as…', icon: 'copy', run: openSaveLayoutAs },
    { id: 'layout-manage', group: 'Layout', label: 'Manage layouts…', icon: 'layout', run: openManageLayouts },
    { id: 'theme-dark', group: 'Appearance', label: 'Theme: Dark', icon: 'moon', run: () => useUiStore.getState().setTheme('dark') },
    { id: 'theme-light', group: 'Appearance', label: 'Theme: Light', icon: 'sun', run: () => useUiStore.getState().setTheme('light') },
    { id: 'theme-system', group: 'Appearance', label: 'Theme: Match system', icon: 'contrast', run: () => useUiStore.getState().setTheme('system') },
    { id: 'shortcuts', group: 'Help', label: 'Keyboard shortcuts', icon: 'keyboard', shortcut: HOTKEYS.shortcuts[0], run: () => ui.openDialog('shortcuts') },
  ];
  return commands;
}

/** Commands whose label, group or keywords contain every word of `query` (case-insensitive). */
export function filterCommands(commands: readonly Command[], query: string): Command[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...commands];
  return commands.filter((command) => {
    const haystack = `${command.label} ${command.group} ${command.keywords ?? ''}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}
