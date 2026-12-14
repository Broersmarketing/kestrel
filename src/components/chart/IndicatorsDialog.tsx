import { useMemo, useState } from 'react';
import { INDICATOR_DEFS, formatIndicatorLabel } from '../../indicators';
import type { IndicatorDef, IndicatorInstance } from '../../indicators';
import { MAX_INDICATORS, useChartStore, useUiStore } from '../../store';
import { Badge, Button, Dialog, EmptyState, IconButton, Tab, TabList, TabPanel, Tabs, TextField, useMediaQuery } from '../../ui';
import { removeIndicatorWithUndo } from './lib/indicatorCommands';
import { useChartView } from './viewStore';
import './IndicatorDialogs.css';

const CATEGORY_ORDER: readonly IndicatorDef['category'][] = ['Trend', 'Momentum', 'Volatility', 'Volume'];

const PLACEMENT_LABELS: Record<IndicatorDef['placement'], string> = {
  overlay: 'Overlay',
  pane: 'Separate pane',
};

interface Feedback {
  tone: 'ok' | 'error';
  text: string;
}

function matches(def: IndicatorDef, query: string): boolean {
  if (query === '') return true;
  const haystack = `${def.name} ${def.shortName} ${def.category} ${def.description} ${PLACEMENT_LABELS[def.placement]}`.toLowerCase();
  return query.split(/\s+/).every((word) => haystack.includes(word));
}

interface ActiveRowProps {
  instance: IndicatorInstance;
}

/** One indicator that is on the chart, with its settings / hide / remove actions. */
function ActiveRow({ instance }: ActiveRowProps) {
  const openSettings = useChartView((state) => state.openSettings);
  const label = formatIndicatorLabel(instance);
  return (
    <li className="k-ind-row" data-hidden={instance.visible ? undefined : ''}>
      <div className="k-ind-row__text">
        <span className="k-ind-row__name">{label}</span>
        {instance.visible ? null : <Badge>Hidden</Badge>}
      </div>
      <div className="k-ind-row__actions">
        <IconButton icon="sliders" label={`${label} settings`} onClick={() => openSettings(instance.id)} />
        <IconButton
          icon={instance.visible ? 'eye' : 'eye-off'}
          label={instance.visible ? `Hide ${label}` : `Show ${label}`}
          onClick={() => useChartStore.getState().toggleIndicatorVisible(instance.id)}
        />
        <IconButton icon="trash" label={`Remove ${label}`} onClick={() => removeIndicatorWithUndo(instance)} />
      </div>
    </li>
  );
}

/**
 * The indicator picker. "Add" lists every available indicator grouped by category, searchable,
 * with its description and where it is drawn; "On this chart" lists the active instances with
 * settings, hide and remove. Opened from the chart toolbar through `useUiStore().indicatorsOpen`.
 */
export function IndicatorsDialog() {
  const open = useUiStore((state) => state.indicatorsOpen);
  const instances = useChartStore((state) => state.indicators);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('add');
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const touch = useMediaQuery('(pointer: coarse)', false);

  const normalized = query.trim().toLowerCase();
  const groups = useMemo(
    () =>
      CATEGORY_ORDER.map((category) => ({
        category,
        defs: INDICATOR_DEFS.filter((def) => def.category === category && matches(def, normalized)),
      })).filter((group) => group.defs.length > 0),
    [normalized],
  );
  const full = instances.length >= MAX_INDICATORS;
  const onChart = (def: IndicatorDef): number => instances.filter((instance) => instance.type === def.type).length;

  const close = (): void => {
    useUiStore.getState().closeDialog('indicators');
    setQuery('');
    setTab('add');
    setFeedback(null);
  };

  const add = (def: IndicatorDef): void => {
    const result = useChartStore.getState().addIndicator(def.type);
    if (!result.ok) {
      setFeedback({ tone: 'error', text: result.error });
      return;
    }
    const added = useChartStore.getState().indicators.find((instance) => instance.id === result.id);
    setFeedback({ tone: 'ok', text: `${added ? formatIndicatorLabel(added) : def.shortName} added to the chart.` });
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Indicators"
      description="Calculated from the bars on the chart."
      className="k-ind-dialog"
      footer={
        <Button variant="primary" onClick={close}>
          Done
        </Button>
      }
    >
      <Tabs value={tab} onValueChange={setTab} className="k-ind-dialog__tabs">
        <TabList aria-label="Indicators">
          <Tab value="add" icon="plus">
            Add
          </Tab>
          <Tab value="active" icon="indicator" count={instances.length}>
            On this chart
          </Tab>
        </TabList>

        <TabPanel value="add" className="k-ind-dialog__panel">
          <div className="k-ind-dialog__search">
            <TextField
              label="Search indicators"
              hideLabel
              placeholder="Search by name or category"
              leadingIcon="search"
              clearable
              value={query}
              onValueChange={setQuery}
              // On touch screens focusing the field would raise the keyboard over half the list.
              data-autofocus={touch ? undefined : ''}
            />
            <p className="k-ind-dialog__feedback" role="status" data-tone={feedback?.tone}>
              {feedback?.text ?? (full ? `This chart already has ${MAX_INDICATORS} indicators, the most it can show. Remove one to add another.` : '')}
            </p>
          </div>
          {groups.length === 0 ? (
            <EmptyState
              size="sm"
              icon="search"
              title={`No indicator matches "${query.trim()}"`}
              description="Try a shorter name such as EMA, RSI or MACD."
              action={{ label: 'Clear search', onClick: () => setQuery('') }}
            />
          ) : (
            groups.map((group) => (
              <section key={group.category} className="k-ind-group" aria-label={group.category}>
                <h3 className="k-ind-group__title">{group.category}</h3>
                <ul className="k-ind-list">
                  {group.defs.map((def) => (
                    <li key={def.type} className="k-ind-row">
                      <div className="k-ind-row__text">
                        <span className="k-ind-row__name">
                          {def.name} <span className="k-ind-row__short">{def.shortName}</span>
                        </span>
                        <span className="k-ind-row__description">{def.description}</span>
                        <Badge className="k-ind-row__placement">{PLACEMENT_LABELS[def.placement]}</Badge>
                        {onChart(def) > 0 ? (
                          <Badge tone="accent" icon="check">
                            {onChart(def) === 1 ? 'On chart' : `On chart × ${onChart(def)}`}
                          </Badge>
                        ) : null}
                      </div>
                      <Button size="sm" leadingIcon="plus" aria-label={`Add ${def.name}`} onClick={() => add(def)}>
                        Add
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </TabPanel>

        <TabPanel value="active" className="k-ind-dialog__panel">
          {instances.length === 0 ? (
            <EmptyState
              size="sm"
              icon="indicator"
              title="No indicators on this chart"
              description="Add a moving average, RSI or MACD to study the price action."
              action={{ label: 'Add an indicator', icon: 'plus', onClick: () => setTab('add') }}
            />
          ) : (
            <>
              <p className="k-ind-dialog__count">
                {instances.length} of {MAX_INDICATORS} indicators in use.
              </p>
              <ul className="k-ind-list">
                {instances.map((instance) => (
                  <ActiveRow key={instance.id} instance={instance} />
                ))}
              </ul>
            </>
          )}
        </TabPanel>
      </Tabs>
    </Dialog>
  );
}
