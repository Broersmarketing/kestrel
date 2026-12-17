import { useState } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react';
import { getSymbol } from '../../data';
import { MAX_COMPARE_SYMBOLS, compareColor, useChartPrefsStore, useChartStore, useUiStore } from '../../store';
import type { SymbolInfo } from '../../types';
import { Button, Dialog, IconButton } from '../../ui';
import { SymbolPicker } from '../common/SymbolPicker';
import './CompareDialog.css';
import { SourceLogo } from '../common/SourceLogo';

interface Feedback {
  text: string;
  tone: 'neutral' | 'danger';
}

interface CompareToggleProps {
  symbol: string;
  onToggle: (symbol: string) => void;
}

/** The per-result "Compare" / "Added" toggle. */
function CompareToggle({ symbol, onToggle }: CompareToggleProps) {
  const added = useChartPrefsStore((state) => state.compareSymbols.includes(symbol));
  const charted = useChartStore((state) => state.symbol === symbol);
  if (charted) return <span className="k-compare__charted">On the chart</span>;
  // The picker also selects a row on click or Enter; the toggle must not trigger that as well.
  const onClick = (event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    onToggle(symbol);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
  };
  return (
    <Button
      size="sm"
      variant={added ? 'ghost' : 'secondary'}
      leadingIcon={added ? 'check' : 'plus'}
      aria-pressed={added}
      aria-label={`Compare ${symbol}`}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      {added ? 'Added' : 'Compare'}
    </Button>
  );
}

/**
 * "Compare": lay other symbols over the chart as lines. The symbols already compared are listed
 * at the top with a remove button; the search below adds more (choosing a result adds it, and the
 * dialog stays open so several can be added in a row). Lines are rescaled so they start together
 * at the left edge of the view; the legend shows each symbol's own price and change.
 */
export function CompareDialog() {
  const open = useUiStore((state) => state.compareOpen);
  const closeDialog = useUiStore((state) => state.closeDialog);
  const compared = useChartPrefsStore((state) => state.compareSymbols);
  const charted = useChartStore((state) => state.symbol);
  const recent = useChartStore((state) => state.recentSymbols);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const close = (): void => {
    setFeedback(null);
    closeDialog('compare');
  };

  const toggle = (symbol: string): void => {
    const prefs = useChartPrefsStore.getState();
    if (prefs.compareSymbols.includes(symbol)) {
      prefs.removeCompareSymbol(symbol);
      setFeedback({ text: `${symbol} removed from the comparison.`, tone: 'neutral' });
      return;
    }
    add(symbol);
  };

  const add = (symbol: string): void => {
    if (symbol === useChartStore.getState().symbol) {
      setFeedback({ text: `${symbol} is the charted symbol. Pick another one to compare with it.`, tone: 'neutral' });
      return;
    }
    if (useChartPrefsStore.getState().compareSymbols.includes(symbol)) {
      setFeedback({ text: `${symbol} is already compared.`, tone: 'neutral' });
      return;
    }
    const result = useChartPrefsStore.getState().addCompareSymbol(symbol);
    setFeedback(result.ok ? { text: `${symbol} added to the chart.`, tone: 'neutral' } : { text: result.error, tone: 'danger' });
  };

  const onSelect = (info: SymbolInfo): void => add(info.symbol);

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Compare symbols"
      description={`Lay up to ${MAX_COMPARE_SYMBOLS} symbols over ${charted}. The lines start together at the left edge of the view, so equal moves look equal.`}
      className="k-compare-dialog"
      footer={
        compared.length > 0 ? (
          <Button variant="ghost" onClick={() => useChartPrefsStore.getState().clearCompareSymbols()}>
            Remove all
          </Button>
        ) : undefined
      }
    >
      {compared.length > 0 ? (
        <ul className="k-compare__list" aria-label="Compared symbols">
          {compared.map((symbol) => (
            <li key={symbol} className="k-compare__item" data-charted={symbol === charted ? '' : undefined}>
              <span className="k-compare__key" style={{ '--k-key': compareColor(compared, symbol) } as CSSProperties} aria-hidden="true" />
              <span className="k-compare__symbol">
                {symbol}
                <SourceLogo symbol={symbol} />
              </span>
              <span className="k-compare__name">{symbol === charted ? 'hidden while it is the charted symbol' : (getSymbol(symbol)?.name ?? '')}</span>
              <IconButton size="sm" icon="close" label={`Remove ${symbol}`} onClick={() => toggle(symbol)} />
            </li>
          ))}
        </ul>
      ) : null}
      <p className="k-compare__feedback" role="status" data-tone={feedback?.tone}>
        {feedback?.text ?? ''}
      </p>
      <div className="k-compare__picker">
        <SymbolPicker
          autoFocus
          recent={recent}
          onSelect={onSelect}
          renderAction={(info) => <CompareToggle symbol={info.symbol} onToggle={toggle} />}
          label="Search symbols to compare"
          placeholder="Ticker or name, for example ethereum or SOLUSDT"
        />
      </div>
    </Dialog>
  );
}
