import { useState } from 'react';
import { MARKETS } from '../../account';
import type { ChartDefaults, MarketId } from '../../account';
import { CHART_TYPES, CHART_TYPE_LABELS } from '../../chart';
import type { ChartType } from '../../chart';
import { adoptSymbol, getSymbol } from '../../data';
import { PALETTE_IDS, THEME_PREFERENCES, useChartStore, useUiStore } from '../../store';
import type { PaletteId, ThemePreference } from '../../store';
import type { SymbolInfo } from '../../types';
import { INTERVALS, INTERVAL_LABELS } from '../../types';
import { Dialog, Icon, SegmentedControl, Select } from '../../ui';
import type { IconName } from '../../ui';
import { SymbolAvatar } from '../common/SymbolAvatar';
import { SymbolPicker } from '../common/SymbolPicker';
import '../search/SymbolSearchDialog.css';
import './account.css';

const THEME_OPTIONS: Record<ThemePreference, { label: string; icon: IconName }> = {
  dark: { label: 'Dark', icon: 'moon' },
  light: { label: 'Light', icon: 'sun' },
  system: { label: 'Match system', icon: 'contrast' },
};

const PALETTE_OPTIONS: Record<PaletteId, { label: string; detail: string }> = {
  classic: { label: 'Classic', detail: 'Green for up, red for down' },
  cb: { label: 'Colour-blind safe', detail: 'Blue for up, orange for down' },
};

/**
 * Theme and direction colours. These act on the app at once (the page itself is the preview) and,
 * for someone signed in, are saved to the account as they change (see account/sync), so they
 * need no save button.
 */
export function LookFields() {
  const theme = useUiStore((state) => state.theme);
  const palette = useUiStore((state) => state.palette);
  const setTheme = useUiStore((state) => state.setTheme);
  const setPalette = useUiStore((state) => state.setPalette);
  return (
    <div className="k-prefs__stack">
      <div className="k-prefs__field">
        <span className="k-prefs__label" id="prefs-theme">
          Theme
        </span>
        <SegmentedControl
          aria-labelledby="prefs-theme"
          value={theme}
          onChange={setTheme}
          options={THEME_PREFERENCES.map((value) => ({ value, label: THEME_OPTIONS[value].label, icon: THEME_OPTIONS[value].icon }))}
        />
      </div>
      <fieldset className="k-prefs__choices">
        <legend className="k-prefs__label">Colours for up and down</legend>
        {PALETTE_IDS.map((id) => (
          <label key={id} className="k-prefs__choice">
            <input type="radio" name="prefs-palette" value={id} checked={palette === id} onChange={() => setPalette(id)} />
            <span className="k-prefs__choice-text">
              <strong>{PALETTE_OPTIONS[id].label}</strong>
              <span>{PALETTE_OPTIONS[id].detail}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}

/** Props for {@link MarketsField}. */
export interface MarketsFieldProps {
  value: readonly MarketId[];
  onChange: (markets: MarketId[]) => void;
}

/** The markets someone follows: any number of them, each with a few of the symbols it stands for. */
export function MarketsField({ value, onChange }: MarketsFieldProps) {
  const toggle = (id: MarketId, checked: boolean): void => {
    // Kept in display order, whatever the order of ticking.
    onChange(MARKETS.map((market) => market.id).filter((entry) => (entry === id ? checked : value.includes(entry))));
  };
  return (
    <fieldset className="k-prefs__choices k-prefs__choices--grid">
      <legend className="sr-only">Markets you follow</legend>
      {MARKETS.map((market) => (
        <label key={market.id} className="k-prefs__choice">
          <input type="checkbox" checked={value.includes(market.id)} onChange={(event) => toggle(market.id, event.target.checked)} />
          <span className="k-prefs__choice-text">
            <strong>{market.label}</strong>
            <span>{market.blurb}</span>
            <span className="k-prefs__tickers num">{market.picks.slice(0, 3).join(' · ')}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** Props for {@link ChartFields}. */
export interface ChartFieldsProps {
  value: ChartDefaults;
  onChange: (chart: ChartDefaults) => void;
}

/** The starting chart: its symbol (chosen in the symbol search), timeframe and chart type. */
export function ChartFields({ value, onChange }: ChartFieldsProps) {
  const [picking, setPicking] = useState(false);
  const recent = useChartStore((state) => state.recentSymbols);
  const info = getSymbol(value.symbol);

  const choose = (chosen: SymbolInfo): void => {
    // A listing found abroad is kept in this browser, like one chosen in the workspace's search.
    void adoptSymbol(chosen.symbol);
    onChange({ ...value, symbol: chosen.symbol });
    setPicking(false);
  };

  return (
    <div className="k-prefs__stack">
      <div className="k-prefs__field">
        <span className="k-prefs__label" id="prefs-symbol">
          Symbol
        </span>
        <button type="button" className="k-prefs__symbol" aria-haspopup="dialog" aria-describedby="prefs-symbol" onClick={() => setPicking(true)}>
          {info ? <SymbolAvatar info={info} size={28} /> : null}
          <span className="k-prefs__symbol-text">
            <strong>{value.symbol}</strong>
            <span>{info ? info.name : 'Not in this browser’s symbol list. Choose another to see it here.'}</span>
          </span>
          <span className="k-prefs__symbol-change">
            Change
            <Icon name="search" size={14} />
          </span>
        </button>
      </div>
      <div className="k-prefs__field">
        <span className="k-prefs__label" id="prefs-interval">
          Timeframe
        </span>
        <SegmentedControl
          aria-labelledby="prefs-interval"
          value={value.interval}
          onChange={(interval) => onChange({ ...value, interval })}
          options={INTERVALS.map((interval) => ({ value: interval, label: interval, ariaLabel: INTERVAL_LABELS[interval] }))}
        />
      </div>
      <Select
        label="Chart type"
        fullWidth={false}
        value={value.chartType}
        onValueChange={(chartType) => onChange({ ...value, chartType: chartType as ChartType })}
        options={CHART_TYPES.map((type) => ({ value: type, label: CHART_TYPE_LABELS[type] }))}
      />
      <Dialog open={picking} onClose={() => setPicking(false)} title="Choose your starting symbol" className="k-search-dialog">
        <SymbolPicker autoFocus recent={recent} onSelect={choose} label="Search symbols" placeholder="Symbol or name" />
      </Dialog>
    </div>
  );
}
