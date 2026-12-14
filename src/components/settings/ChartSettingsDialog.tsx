import type { ReactNode } from 'react';
import { CHART_TYPES, CHART_TYPE_LABELS, CURSOR_MODES, candleColorsOf, readChartTheme } from '../../chart';
import type { CandleColors, ChartType, CursorMode } from '../../chart';
import { CANDLE_PRESETS, useChartPrefsStore, useChartStore, useResolvedTheme, useToolsStore, useUiStore } from '../../store';
import type { PaletteId, ThemePreference } from '../../store';
import { Button, Dialog, Select, Switch } from '../../ui';
import { CURSOR_MODE_LABELS } from '../chart/lib/toolCatalog';
import { CandleColorField } from './CandleColorField';
import './settings.css';

const CHART_TYPE_OPTIONS = CHART_TYPES.map((type) => ({ value: type, label: CHART_TYPE_LABELS[type] }));
const CURSOR_OPTIONS = CURSOR_MODES.map((mode) => ({ value: mode, label: CURSOR_MODE_LABELS[mode] }));
const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'Match system' },
];
const PALETTE_OPTIONS: { value: PaletteId; label: string }[] = [
  { value: 'classic', label: 'Green up, red down' },
  { value: 'cb', label: 'Blue up, orange down (colour-blind safe)' },
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="k-chart-settings__section" aria-label={title}>
      <h3 className="k-chart-settings__title">{title}</h3>
      <div className="k-chart-settings__rows">{children}</div>
    </section>
  );
}

const CANDLE_ROWS: readonly { part: string; up: keyof CandleColors; down: keyof CandleColors; noFill?: boolean }[] = [
  { part: 'Body', up: 'upBody', down: 'downBody', noFill: true },
  { part: 'Border', up: 'upBorder', down: 'downBorder' },
  { part: 'Wick', up: 'upWick', down: 'downWick' },
];

/** A rising and a falling candle in the given colours, so a change is visible without looking away. */
function CandlePreview({ colors }: { colors: CandleColors }) {
  const candle = (x: number, up: boolean) => {
    const body = up ? colors.upBody : colors.downBody;
    const border = up ? colors.upBorder : colors.downBorder;
    const wick = up ? colors.upWick : colors.downWick;
    const top = up ? 20 : 26;
    const height = up ? 30 : 26;
    return (
      <g>
        <rect x={x + 8.5} y={6} width={2} height={top - 6} fill={wick} />
        <rect x={x + 8.5} y={top + height} width={2} height={66 - top - height} fill={wick} />
        <rect x={x + 1} y={top} width={17} height={height} fill={body} stroke={border} strokeWidth={2} />
      </g>
    );
  };
  return (
    <svg className="k-candle-preview" viewBox="0 0 56 72" width="56" height="72" role="img" aria-label="Preview: a rising and a falling candle">
      {candle(4, true)}
      {candle(32, false)}
    </svg>
  );
}

/** Body, border and wick colours for rising and falling candles, with presets and a way back to the theme. */
function CandleColorsSection() {
  const custom = useChartPrefsStore((state) => state.candleColors);
  // Re-read the theme's own colours when the theme or the direction palette changes.
  useResolvedTheme();
  useUiStore((state) => state.palette);
  const base = candleColorsOf(readChartTheme());
  const colors = custom ?? base;
  const set = (key: keyof CandleColors, color: string): void => useChartPrefsStore.getState().setCandleColor(key, color, base);

  return (
    <Section title="Candle colours">
      <div className="k-candle-colors">
        <CandlePreview colors={colors} />
        <div className="k-candle-colors__grid" role="group" aria-label="Candle colours">
          <span />
          <span className="k-candle-colors__head">Rising</span>
          <span className="k-candle-colors__head">Falling</span>
          {CANDLE_ROWS.map((row) => (
            <div key={row.part} className="k-candle-colors__row" role="group" aria-label={row.part}>
              <span className="k-candle-colors__part">{row.part}</span>
              <CandleColorField label={`Rising ${row.part.toLowerCase()}`} value={colors[row.up]} allowNoFill={row.noFill} onChange={(color) => set(row.up, color)} />
              <CandleColorField label={`Falling ${row.part.toLowerCase()}`} value={colors[row.down]} allowNoFill={row.noFill} onChange={(color) => set(row.down, color)} />
            </div>
          ))}
        </div>
      </div>
      <div className="k-candle-colors__presets" role="group" aria-label="Candle colour presets">
        <Button size="sm" variant={custom ? 'ghost' : 'secondary'} aria-pressed={custom === null} onClick={() => useChartPrefsStore.getState().setCandleColors(null)}>
          Theme colours
        </Button>
        {CANDLE_PRESETS.map((preset) => (
          <Button key={preset.id} size="sm" variant="ghost" onClick={() => useChartPrefsStore.getState().setCandleColors(preset.colors)}>
            {preset.label}
          </Button>
        ))}
      </div>
      <p className="k-chart-settings__note">
        {custom
          ? 'Your colours are used in every theme. Volume bars and the last-price line follow them.'
          : 'Candles follow the theme and the direction colours below. Pick any colour to make your own.'}
      </p>
    </Section>
  );
}

/**
 * Chart settings in one place: how the series is drawn, candle colours (body, border and wick for
 * rising and falling bars, any colour), the canvas (grid, pointer, magnet), which app lines appear
 * on the price pane, and the theme colours. Every change applies at once; there is
 * nothing to save.
 */
export function ChartSettingsDialog() {
  const open = useUiStore((state) => state.chartSettingsOpen);
  const closeDialog = useUiStore((state) => state.closeDialog);
  const theme = useUiStore((state) => state.theme);
  const palette = useUiStore((state) => state.palette);
  const chartType = useChartStore((state) => state.chartType);
  const showVolume = useChartStore((state) => state.showVolume);
  const magnet = useChartStore((state) => state.magnet);
  const cursorMode = useToolsStore((state) => state.cursorMode);
  const showGrid = useChartPrefsStore((state) => state.showGrid);
  const showTradingLines = useChartPrefsStore((state) => state.showTradingLines);
  const showAlertLines = useChartPrefsStore((state) => state.showAlertLines);

  return (
    <Dialog open={open} onClose={() => closeDialog('chartSettings')} title="Chart settings" size="sm" className="k-chart-settings">
      <Section title="Series">
        <Select label="Chart type" options={CHART_TYPE_OPTIONS} value={chartType} onValueChange={(value) => useChartStore.getState().setChartType(value as ChartType)} fullWidth />
        <Switch label="Volume bars" checked={showVolume} onCheckedChange={() => useChartStore.getState().toggleVolume()} />
      </Section>
      <CandleColorsSection />
      <Section title="Canvas">
        <Switch label="Grid lines" checked={showGrid} onCheckedChange={(checked) => useChartPrefsStore.getState().setShowGrid(checked)} />
        <Select label="Pointer" options={CURSOR_OPTIONS} value={cursorMode} onValueChange={(value) => useToolsStore.getState().setCursorMode(value as CursorMode)} fullWidth />
        <Switch label="Snap drawings to prices (magnet)" checked={magnet} onCheckedChange={() => useChartStore.getState().toggleMagnet()} />
      </Section>
      <Section title="Lines on the price pane">
        <Switch label="Positions and working orders" checked={showTradingLines} onCheckedChange={(checked) => useChartPrefsStore.getState().setShowTradingLines(checked)} />
        <Switch label="Price alerts" checked={showAlertLines} onCheckedChange={(checked) => useChartPrefsStore.getState().setShowAlertLines(checked)} />
      </Section>
      <Section title="Colours">
        <Select label="Theme" options={THEME_OPTIONS} value={theme} onValueChange={(value) => useUiStore.getState().setTheme(value as ThemePreference)} fullWidth />
        <Select label="Direction colours" options={PALETTE_OPTIONS} value={palette} onValueChange={(value) => useUiStore.getState().setPalette(value as PaletteId)} fullWidth />
      </Section>
    </Dialog>
  );
}
